import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { hasAdminFinanceAccess } from "@/app/lib/auth/admin-finance";
import {
  buildEmployeeProfileApiResponse,
  employeeVisibleToOrganization,
  stripConfidentialFinanceFields,
} from "@/app/direction/ressources/employes/employee-profile-shared";
import { isValidEmail, normalizeEmail } from "@/app/lib/account-requests.shared";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";
import {
  countEmployeeLinkedHistory,
  employeeHasHistory,
} from "@/app/lib/employee-account-history.server";
import {
  hasScheduleSnapshotChanged,
  notifyEmployeeScheduleUpdated,
  type EmployeeNotifyChannelStatus,
} from "@/app/lib/employee-schedule-notify.server";
import {
  sanitizeWeeklyScheduleConfig,
  validateWeeklyScheduleForSave,
  type WeeklyScheduleConfig,
} from "@/app/lib/weekly-schedule";

export const dynamic = "force-dynamic";

const ROUTE = "/api/direction/ressources/employes/[id]";

/** Colonnes optionnelles (migrations) : on peut les retirer du PATCH si absentes en base. */
const OPTIONAL_CHAUFFEUR_PROFILE_COLUMNS = [
  "weekly_schedule_config",
  "effectifs_department_key",
  "effectifs_secondary_department_keys",
  "effectifs_primary_location",
  "effectifs_secondary_locations",
  "can_deliver",
  "default_weekly_hours",
  "schedule_active",
  "fonctions",
  "fonction_autre",
] as const;

const EFFECTIFS_COLUMNS_FOR_NULL = new Set([
  "effectifs_department_key",
  "effectifs_secondary_department_keys",
  "effectifs_primary_location",
  "effectifs_secondary_locations",
  "can_deliver",
  "default_weekly_hours",
  "schedule_active",
]);

type SupabaseLikeError = {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
};

function logEmployeeProfileSave(
  phase: string,
  employeeId: number,
  payload: Record<string, unknown> | null,
  error: unknown
) {
  const e = error as SupabaseLikeError;
  console.error("[employee-profile-save]", {
    phase,
    route: ROUTE,
    employeeId,
    payloadKeys: payload ? Object.keys(payload) : [],
    message: e?.message,
    code: e?.code,
    details: e?.details,
    hint: e?.hint,
    stack: error instanceof Error ? error.stack : undefined,
  });
}

function isUnknownChauffeursColumnError(error: SupabaseLikeError): boolean {
  const code = String(error.code ?? "");
  if (code === "42703" || code === "PGRST204") {
    return true;
  }
  const text = `${error.message ?? ""} ${error.details ?? ""} ${error.hint ?? ""}`.toLowerCase();
  if (text.includes("42703")) {
    return true;
  }
  if (!OPTIONAL_CHAUFFEUR_PROFILE_COLUMNS.some((c) => text.includes(c))) {
    return false;
  }
  return (
    text.includes("does not exist") ||
    text.includes("n'existe pas") ||
    text.includes("could not find") ||
    text.includes("unknown column") ||
    (text.includes("colonne") && text.includes("inconnue"))
  );
}

function extractMissingColumnName(error: SupabaseLikeError): string | null {
  const text = `${error.message ?? ""} ${error.details ?? ""}`;
  let m = text.match(/column\s+\"?([\w_]+)\"?\s+does\s+not\s+exist/i);
  if (m?.[1]) return m[1];
  m = text.match(/['\"]([\w_]+)['\"]\s+column\s+of\s+['\"]chauffeurs['\"]/i);
  if (m?.[1]) return m[1];
  m = text.match(/could not find the ['\"]([\w_]+)['\"] column/i);
  if (m?.[1]) return m[1];
  return null;
}

function stripReadOnlyKeys(body: Record<string, unknown>): Record<string, unknown> {
  const next = { ...body };
  delete next.id;
  delete next.auth_user_id;
  delete next.organization_id;
  delete next.organization_company_id;
  return next;
}

async function findAuthUserByEmailForEmployeeRoute(email: string) {
  const supabase = createAdminSupabaseClient();
  let page = 1;
  const perPage = 200;

  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage,
    });

    if (error) {
      throw error;
    }

    const matchedUser = data.users.find((item) => item.email?.toLowerCase() === email);

    if (matchedUser) {
      return matchedUser;
    }

    if (data.users.length < perPage) {
      return null;
    }

    page += 1;
  }
}

function jsonError(
  status: number,
  error: string,
  extra?: { code?: string; details?: string; hint?: string }
) {
  return NextResponse.json(
    {
      success: false,
      error,
      code: extra?.code,
      details: extra?.details,
      hint: extra?.hint,
    },
    { status }
  );
}

function formatDbErrorForClient(error: SupabaseLikeError): string {
  const col = extractMissingColumnName(error);
  if (col && !OPTIONAL_CHAUFFEUR_PROFILE_COLUMNS.includes(col as (typeof OPTIONAL_CHAUFFEUR_PROFILE_COLUMNS)[number])) {
    return `Colonne manquante dans la base : ${col}`;
  }

  const code = error.code ?? "";
  if (code === "23502") {
    const m = (error.message ?? "").match(/column \"(\w+)\"/i);
    const c = m?.[1];
    if (c === "effectifs_department_key") {
      return "Veuillez sélectionner un département effectifs avant d'enregistrer.";
    }
    if (c && EFFECTIFS_COLUMNS_FOR_NULL.has(c)) {
      return `Configuration effectifs incomplète : ${c}`;
    }
  }

  const msg = (error.message ?? "").trim();
  if (msg) return msg;
  return "Erreur lors de l'enregistrement en base.";
}

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const { user, role, organizationId } = await getAuthenticatedRequestUser(req);
    if (!user) {
      return jsonError(401, "Non authentifié.");
    }
    if (role !== "direction" && role !== "admin") {
      return jsonError(403, "Accès refusé.");
    }
    if (!organizationId) {
      return jsonError(403, "Membership organisation active requise.");
    }

    const { id: idParam } = await ctx.params;
    const employeeId = Number.parseInt(idParam, 10);
    if (!Number.isFinite(employeeId)) {
      return jsonError(400, "Identifiant employé invalide.");
    }

    const supabase = createAdminSupabaseClient();
    const { data, error } = await supabase
      .from("chauffeurs")
      .select("*")
      .eq("id", employeeId)
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (error) {
      console.error("[employee-profile-load]", {
        phase: "db_select",
        route: ROUTE,
        employeeId,
        message: error.message,
        code: error.code,
      });
      return jsonError(500, "Impossible de charger la fiche employé.");
    }

    if (!data) {
      return jsonError(404, "Employé introuvable.");
    }

    const canManageConfidentialFinance = hasAdminFinanceAccess(user, role);
    const profile = buildEmployeeProfileApiResponse(
      data as Record<string, unknown>,
      canManageConfidentialFinance
    );

    return NextResponse.json({
      success: true,
      profile,
    });
  } catch (error) {
    console.error("[employee-profile-load]", error);
    return jsonError(
      500,
      error instanceof Error && error.message
        ? error.message
        : "Impossible de charger la fiche employé."
    );
  }
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  let employeeId = 0;
  let payloadForLog: Record<string, unknown> | null = null;

  try {
    const { user, role, organizationId } = await getAuthenticatedRequestUser(req);
    if (!user) {
      return jsonError(401, "Non authentifié.");
    }
    if (role !== "direction" && role !== "admin") {
      return jsonError(403, "Accès refusé.");
    }
    if (!organizationId) {
      return jsonError(403, "Membership organisation active requise.");
    }

    const { id: idParam } = await ctx.params;
    const parsedId = Number.parseInt(idParam, 10);
    if (!Number.isFinite(parsedId)) {
      return jsonError(400, "Identifiant employé invalide.");
    }
    employeeId = parsedId;

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      logEmployeeProfileSave("parse_body", employeeId, null, new SyntaxError("Invalid JSON"));
      return jsonError(400, "Corps de requête JSON invalide.");
    }

    payloadForLog = body;

    if ("weekly_schedule_config" in body && body.weekly_schedule_config != null) {
      const raw = body.weekly_schedule_config;
      const sanitized = sanitizeWeeklyScheduleConfig(raw);
      if (!sanitized) {
        const err = { message: "Horaire hebdomadaire invalide.", code: "weekly_invalid" };
        logEmployeeProfileSave("validate_weekly", employeeId, body, err);
        return jsonError(400, "Horaire hebdomadaire invalide.", {
          code: err.code,
          details: typeof raw === "object" ? JSON.stringify(raw).slice(0, 500) : String(raw),
        });
      }
      const weeklyCheck = validateWeeklyScheduleForSave(sanitized as WeeklyScheduleConfig);
      if (!weeklyCheck.ok) {
        logEmployeeProfileSave("validate_weekly", employeeId, body, { message: weeklyCheck.message });
        return jsonError(400, weeklyCheck.message);
      }
      body.weekly_schedule_config = sanitized;
    }

    const primaryDept = body.effectifs_department_key;
    const hasSecondaryDept =
      Array.isArray(body.effectifs_secondary_department_keys) &&
      (body.effectifs_secondary_department_keys as unknown[]).length > 0;
    const hasPrimaryLoc =
      typeof body.effectifs_primary_location === "string" &&
      body.effectifs_primary_location.trim() !== "";
    const hasSecondaryLoc =
      Array.isArray(body.effectifs_secondary_locations) &&
      (body.effectifs_secondary_locations as unknown[]).length > 0;
    if (
      (hasSecondaryDept || hasPrimaryLoc || hasSecondaryLoc) &&
      (primaryDept == null || primaryDept === "")
    ) {
      const err = {
        message:
          "Veuillez sélectionner un département effectifs avant d'enregistrer, ou retirez les emplacements / départements secondaires.",
        code: "effectifs_incomplete",
      };
      logEmployeeProfileSave("validate_effectifs", employeeId, body, err);
      return jsonError(400, err.message, { code: err.code });
    }

    let updatePayload = stripReadOnlyKeys(body);
    const canManageConfidentialFinance = hasAdminFinanceAccess(user, role);
    if (!canManageConfidentialFinance) {
      updatePayload = stripConfidentialFinanceFields(updatePayload);
    }
    const supabase = createAdminSupabaseClient();

    const { data: beforeRow } = await supabase
      .from("chauffeurs")
      .select("*")
      .eq("id", employeeId)
      .maybeSingle();

    if (
      !beforeRow ||
      !employeeVisibleToOrganization(
        typeof beforeRow.organization_id === "string" ? beforeRow.organization_id : null,
        organizationId
      )
    ) {
      return jsonError(404, "Employé introuvable.");
    }

    const previousCourrielSnapshot =
      typeof beforeRow.courriel === "string" ? beforeRow.courriel : null;

    if ("courriel" in updatePayload) {
      const rawCourriel = updatePayload.courriel;
      const trimmed =
        rawCourriel == null || rawCourriel === ""
          ? ""
          : String(rawCourriel).trim();
      const nextNorm = trimmed ? normalizeEmail(trimmed) : null;
      const prevNorm = beforeRow.courriel
        ? normalizeEmail(String(beforeRow.courriel))
        : null;

      if (nextNorm && !isValidEmail(nextNorm)) {
        return jsonError(400, "Format de courriel invalide.");
      }

      if (nextNorm && nextNorm !== prevNorm) {
        const { data: dupRows, error: dupErr } = await supabase
          .from("chauffeurs")
          .select("id")
          .eq("courriel", nextNorm)
          .neq("id", employeeId)
          .limit(1);

        if (dupErr) {
          logEmployeeProfileSave("email_dup_check", employeeId, updatePayload, dupErr);
          return jsonError(500, dupErr.message ?? "Erreur validation courriel.");
        }

        if (dupRows && dupRows.length > 0) {
          return jsonError(
            409,
            "Impossible de modifier le courriel : ce courriel est déjà utilisé.",
            { code: "email_already_used" }
          );
        }

        const otherAuth = await findAuthUserByEmailForEmployeeRoute(nextNorm);
        const authUserId =
          typeof beforeRow.auth_user_id === "string" ? beforeRow.auth_user_id : null;
        if (otherAuth && otherAuth.id !== authUserId) {
          return jsonError(
            409,
            "Impossible de modifier le courriel : ce courriel est déjà utilisé.",
            { code: "email_already_used" }
          );
        }
      }

      updatePayload = {
        ...updatePayload,
        courriel: nextNorm,
      };
    }

    const maxAttempts = 20;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const { data, error } = await supabase
        .from("chauffeurs")
        .update(updatePayload)
        .eq("id", employeeId)
        .eq("organization_id", organizationId)
        .select("*")
        .single();

      if (!error) {
        const scheduleChanged = hasScheduleSnapshotChanged(
          beforeRow as Record<string, unknown> | null,
          data as Record<string, unknown>
        );

        type ScheduleNotificationPayload = {
          scheduleChanged: boolean;
          emailStatus?: EmployeeNotifyChannelStatus;
          smsStatus?: EmployeeNotifyChannelStatus;
        };

        let scheduleNotification: ScheduleNotificationPayload = { scheduleChanged: false };

        if (scheduleChanged) {
          try {
            const r = await notifyEmployeeScheduleUpdated({
              employeeId,
              nom: typeof data.nom === "string" ? data.nom : null,
              email: typeof data.courriel === "string" ? data.courriel : null,
              phone: typeof data.telephone === "string" ? data.telephone : null,
            });
            scheduleNotification = {
              scheduleChanged: true,
              emailStatus: r.emailStatus,
              smsStatus: r.smsStatus,
            };
          } catch (notifyErr) {
            const e = notifyErr as { message?: string; code?: string; details?: string; hint?: string };
            console.error("[employee-schedule-notify]", "notify_unexpected", {
              employeeId,
              email: typeof data.courriel === "string" ? data.courriel : null,
              phone: data.telephone ? "[redacted]" : null,
              scheduleChanged: true,
              emailStatus: "failed" as const,
              smsStatus: "failed" as const,
              message: e?.message,
              code: e?.code,
              details: e?.details,
              hint: e?.hint,
            });
            scheduleNotification = {
              scheduleChanged: true,
              emailStatus: "failed",
              smsStatus: "failed",
            };
          }
        }

        const newCourrielNorm =
          typeof data.courriel === "string" && data.courriel.trim()
            ? normalizeEmail(data.courriel)
            : null;
        const oldCourrielNorm = previousCourrielSnapshot
          ? normalizeEmail(previousCourrielSnapshot)
          : null;
        const authUid =
          typeof beforeRow.auth_user_id === "string" ? beforeRow.auth_user_id : null;

        if (authUid && newCourrielNorm && newCourrielNorm !== oldCourrielNorm) {
          const { error: authEmailErr } = await supabase.auth.admin.updateUserById(authUid, {
            email: newCourrielNorm,
          });
          if (authEmailErr) {
            await supabase
              .from("chauffeurs")
              .update({ courriel: previousCourrielSnapshot })
              .eq("id", employeeId);
            logEmployeeProfileSave("auth_email_sync_failed", employeeId, { newCourrielNorm, authUid }, authEmailErr);
            return jsonError(
              500,
              `La fiche employé a été conservée. La mise à jour du courriel dans Supabase Auth a échoué : ${authEmailErr.message}`,
              { code: authEmailErr.code ?? undefined }
            );
          }
        }

        const profileResponse = buildEmployeeProfileApiResponse(
          data as Record<string, unknown>,
          canManageConfidentialFinance
        );
        return NextResponse.json({
          success: true,
          profile: profileResponse,
          scheduleNotification,
        });
      }

      if (isUnknownChauffeursColumnError(error)) {
        const missingCol = extractMissingColumnName(error);
        if (
          missingCol &&
          OPTIONAL_CHAUFFEUR_PROFILE_COLUMNS.includes(
            missingCol as (typeof OPTIONAL_CHAUFFEUR_PROFILE_COLUMNS)[number]
          ) &&
          missingCol in updatePayload
        ) {
          logEmployeeProfileSave("db_update_retry_drop_column", employeeId, updatePayload, error);
          const nextPayload = { ...updatePayload } as Record<string, unknown>;
          delete nextPayload[missingCol];
          updatePayload = nextPayload;
          continue;
        }
        if (missingCol) {
          logEmployeeProfileSave("db_update", employeeId, updatePayload, error);
          const msg = `Colonne manquante dans la base : ${missingCol}`;
          return jsonError(500, msg, {
            code: error.code,
            details: error.details,
            hint: error.hint,
          });
        }
        let dropped = false;
        for (const c of OPTIONAL_CHAUFFEUR_PROFILE_COLUMNS) {
          if (c in updatePayload) {
            logEmployeeProfileSave("db_update_retry_drop_optional", employeeId, updatePayload, error);
            const nextPayload = { ...updatePayload } as Record<string, unknown>;
            delete nextPayload[c];
            updatePayload = nextPayload;
            dropped = true;
            break;
          }
        }
        if (dropped) continue;
      }

      logEmployeeProfileSave("db_update", employeeId, updatePayload, error);
      const userMsg = formatDbErrorForClient(error);
      return jsonError(500, userMsg, {
        code: error.code,
        details: error.details,
        hint: error.hint,
      });
    }

    logEmployeeProfileSave("db_update", employeeId, updatePayload, new Error("max_retries"));
    return jsonError(500, "Impossible d'enregistrer après plusieurs tentatives.");
  } catch (error) {
    logEmployeeProfileSave("unexpected", employeeId, payloadForLog, error);
    const msg =
      error instanceof Error && error.message
        ? error.message
        : "Erreur inattendue lors de l'enregistrement.";
    return jsonError(500, msg);
  }
}

/**
 * Suppression : si l'employé a un historique opérationnel, désactivation (soft) uniquement.
 * Sinon suppression de la ligne chauffeurs. Ne supprime pas l'utilisateur Auth (hors scope).
 */
export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const { user, role, organizationId } = await getAuthenticatedRequestUser(req);
    if (!user) {
      return jsonError(401, "Non authentifié.");
    }
    if (role !== "direction" && role !== "admin") {
      return jsonError(403, "Accès refusé.");
    }
    if (!organizationId) {
      return jsonError(403, "Membership organisation active requise.");
    }

    const { id: idParam } = await ctx.params;
    const employeeId = Number.parseInt(idParam, 10);
    if (!Number.isFinite(employeeId)) {
      return jsonError(400, "Identifiant employé invalide.");
    }

    const supabase = createAdminSupabaseClient();

    const { data: row } = await supabase
      .from("chauffeurs")
      .select("id, organization_id")
      .eq("id", employeeId)
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (!row) {
      return jsonError(404, "Employé introuvable.");
    }

    const { total } = await countEmployeeLinkedHistory(supabase, employeeId);

    async function softDeactivate(): Promise<{ ok: boolean; error?: string }> {
      let { error } = await supabase
        .from("chauffeurs")
        .update({ actif: false, schedule_active: false })
        .eq("id", employeeId)
        .eq("organization_id", organizationId);
      if (error?.message?.includes("schedule_active")) {
        ({ error } = await supabase
          .from("chauffeurs")
          .update({ actif: false })
          .eq("id", employeeId)
          .eq("organization_id", organizationId));
      }
      if (error) {
        return { ok: false, error: error.message };
      }
      return { ok: true };
    }

    if (employeeHasHistory(total)) {
      const r = await softDeactivate();
      if (!r.ok) {
        console.error("[employee-delete-soft]", r.error);
        return jsonError(500, r.error ?? "Désactivation impossible.");
      }
      return NextResponse.json({
        success: true,
        softDeleted: true,
        message:
          "Ce compte possède un historique. Il a été désactivé au lieu d'être supprimé.",
      });
    }

    const { error: delErr } = await supabase
      .from("chauffeurs")
      .delete()
      .eq("id", employeeId)
      .eq("organization_id", organizationId);

    if (delErr) {
      if (delErr.code === "23503") {
        const r = await softDeactivate();
        if (!r.ok) {
          return jsonError(500, r.error ?? "Impossible de supprimer ou désactiver.");
        }
        return NextResponse.json({
          success: true,
          softDeleted: true,
          message:
            "Ce compte possède un historique. Il a été désactivé au lieu d'être supprimé.",
        });
      }
      console.error("[employee-delete]", delErr);
      return jsonError(500, delErr.message ?? "Suppression impossible.");
    }

    return NextResponse.json({
      success: true,
      deleted: true,
      message: "Compte supprimé.",
    });
  } catch (e) {
    console.error("[employee-delete]", e);
    return jsonError(500, e instanceof Error ? e.message : "Erreur inattendue.");
  }
}
