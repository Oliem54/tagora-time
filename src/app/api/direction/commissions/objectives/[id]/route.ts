import { NextRequest, NextResponse } from "next/server";
import {
  normalizeTargetType,
} from "@/app/lib/commissions/calculate.server";
import {
  computeProgressPercent,
  deriveObjectiveStatus,
} from "@/app/lib/commissions/calculate.server";
import { todayIsoLocal } from "@/app/lib/commissions/commissions.shared";
import { recalculateObjectiveCommissions } from "@/app/lib/commissions/recalculate.server";
import {
  getUserDisplayName,
  loadChauffeurLabels,
  mapDirectionObjectiveOperationalRow,
  mapObjectiveRow,
  requireAdminFinanceCommissionsAccess,
  requireCommissionsAccess,
} from "@/app/api/direction/commissions/_lib";
import { hasAdminFinanceAccess } from "@/app/lib/auth/admin-finance";
import { loadDirectionGrantedOperationalObjectives } from "@/app/lib/commissions/sales-book-grants.server";
import { loadSaleLedgerContext, objectiveHasSaleLines } from "@/app/lib/commissions/sales-ledger.server";
import { localE2eRefuseExternalWrite } from "@/app/lib/auth/local-e2e-respond.server";
import { loadAuthorizedWriteCompanies } from "@/app/lib/livraisons/session-company-scope.server";
import { resolveAuthorizedWriteCompany } from "@/app/lib/livraisons/session-company-scope.shared";

function asText(value: unknown) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asNumber(value: unknown) {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

async function loadGrantedDirectionObjective(
  supabase: ReturnType<typeof import("@/app/lib/supabase/admin").createAdminSupabaseClient>,
  viewerUserId: string,
  objectiveId: string
) {
  const objectiveRes = await supabase
    .from("sales_objectives")
    .select("id, chauffeur_id")
    .eq("id", objectiveId)
    .maybeSingle();

  if (objectiveRes.error || !objectiveRes.data) {
    return { error: "Objectif introuvable.", status: 404 as const };
  }

  const chauffeurId = asNumber((objectiveRes.data as { chauffeur_id?: unknown }).chauffeur_id);
  if (chauffeurId == null || chauffeurId <= 0) {
    return { error: "Acces non autorise a ce livre de ventes.", status: 403 as const };
  }

  const objectives = await loadDirectionGrantedOperationalObjectives(supabase, viewerUserId, {
    chauffeurId,
  });

  if (objectives === "forbidden") {
    return { error: "Acces non autorise a ce livre de ventes.", status: 403 as const };
  }

  const objective = objectives.find((item) => item.id === objectiveId);
  if (!objective) {
    return { error: "Objectif introuvable.", status: 404 as const };
  }

  return { objective };
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireCommissionsAccess(req);
    if (!auth.ok) return auth.response;
    const { supabase, user, role } = auth;
    const { id } = await params;

    if (hasAdminFinanceAccess(user, role)) {
      const todayIso = todayIsoLocal();
      const objectiveRes = await supabase
        .from("sales_objectives")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (objectiveRes.error || !objectiveRes.data) {
        return NextResponse.json(
          { error: objectiveRes.error?.message ?? "Objectif introuvable." },
          { status: 404 }
        );
      }

      const record = objectiveRes.data as Record<string, unknown>;
      const chauffeurId = Number(record.chauffeur_id);
      const labelMap = await loadChauffeurLabels(
        supabase,
        Number.isFinite(chauffeurId) && chauffeurId > 0 ? [chauffeurId] : []
      );
      const mapped = mapObjectiveRow(
        record,
        Number.isFinite(chauffeurId) ? labelMap.get(chauffeurId) ?? null : null
      );

      return NextResponse.json({
        objective: {
          ...mapped,
          computed_status: deriveObjectiveStatus(mapped, todayIso),
          progress_percent: computeProgressPercent(mapped),
        },
      });
    }

    const bundle = await loadGrantedDirectionObjective(supabase, user.id, id);
    if ("error" in bundle) {
      return NextResponse.json({ error: bundle.error }, { status: bundle.status });
    }

    return NextResponse.json(bundle);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur objectif." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const blocked = localE2eRefuseExternalWrite(req);
  if (blocked) return blocked;
  try {
    const auth = await requireAdminFinanceCommissionsAccess(req);
    if (!auth.ok) return auth.response;
    const { supabase, user } = auth;
    const { id } = await params;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const actorName = getUserDisplayName(user);

    const patch: Record<string, unknown> = {
      updated_by: user.id,
      updated_by_name: actorName,
    };

    if (body.title !== undefined) patch.title = asText(body.title);
    if (body.description !== undefined) patch.description = asText(body.description);
    if (body.team_name !== undefined) patch.team_name = asText(body.team_name);
    if (body.company_context !== undefined) {
      const companies = await loadAuthorizedWriteCompanies(user, auth.organizationId);
      const company = resolveAuthorizedWriteCompany(companies, asText(body.company_context));
      if (!company.ok) {
        return NextResponse.json({ error: company.error }, { status: company.status });
      }
      patch.company_context = company.company;
    }
    if (body.period_start !== undefined) patch.period_start = asText(body.period_start);
    if (body.period_end !== undefined) patch.period_end = asText(body.period_end);
    if (body.chauffeur_id !== undefined) {
      const parsed = asNumber(body.chauffeur_id);
      patch.chauffeur_id = parsed ? Math.trunc(parsed) : null;
    }
    if (body.target_type !== undefined) {
      const targetType = normalizeTargetType(body.target_type);
      if (targetType) patch.target_type = targetType;
    }
    if (body.target_amount !== undefined) {
      patch.target_amount = asNumber(body.target_amount);
    }
    if (body.target_sales_count !== undefined) {
      patch.target_sales_count = Math.trunc(asNumber(body.target_sales_count) ?? 0);
    }
    const replacesAchieved =
      body.achieved_amount !== undefined || body.achieved_sales_count !== undefined;
    if (replacesAchieved) {
      const ledgerContext = await loadSaleLedgerContext(
        supabase,
        user,
        id,
        auth.organizationId
      );
      if (!ledgerContext.ok) {
        return NextResponse.json({ error: ledgerContext.error }, { status: ledgerContext.status });
      }
      const ledger = await objectiveHasSaleLines(supabase, id, {
        organizationId: ledgerContext.organizationId,
        organizationCompanyId: ledgerContext.organizationCompanyId,
      });
      if (!ledger.ok) {
        return NextResponse.json({ error: ledger.error }, { status: ledger.status });
      }
      if (ledger.hasLines) {
        return NextResponse.json(
          {
            error:
              "Le realise provient du registre de ventes. Ajoutez une vente, un ajustement ou une correction.",
          },
          { status: 409 }
        );
      }
    }
    if (body.achieved_amount !== undefined) {
      patch.achieved_amount = asNumber(body.achieved_amount) ?? 0;
    }
    if (body.achieved_sales_count !== undefined) {
      patch.achieved_sales_count = Math.trunc(asNumber(body.achieved_sales_count) ?? 0);
    }
    if (body.status !== undefined && typeof body.status === "string") {
      patch.status = body.status;
    }
    if (body.publish === true) patch.status = "active";

    const updateRes = await supabase
      .from("sales_objectives")
      .update(patch)
      .eq("id", id)
      .eq("organization_id", auth.organizationId)
      .select("*")
      .maybeSingle();

    if (updateRes.error || !updateRes.data) {
      return NextResponse.json(
        { error: updateRes.error?.message ?? "Mise a jour impossible." },
        { status: 400 }
      );
    }

    const objectiveOperational = await supabase
      .from("direction_objectives_operational_view")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (objectiveOperational.error || !objectiveOperational.data) {
      return NextResponse.json(
        { error: objectiveOperational.error?.message ?? "Objectif mis a jour mais vue operationnelle inaccessible." },
        { status: 400 }
      );
    }

    let commissionRecalculated = false;
    let commissionError: string | null = null;
    if (replacesAchieved) {
      const recalc = await recalculateObjectiveCommissions(
        supabase,
        id,
        todayIsoLocal(),
        {
          userId: user.id,
          actorName,
        },
        auth.organizationId
      );
      if ("error" in recalc) {
        commissionError = recalc.error ?? null;
      } else {
        commissionRecalculated = true;
      }
    }

    return NextResponse.json({
      objective: mapDirectionObjectiveOperationalRow(
        objectiveOperational.data as Record<string, unknown>
      ),
      commission_recalculated: commissionRecalculated,
      commission_error: commissionError,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur mise a jour." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const blocked = localE2eRefuseExternalWrite(req);
  if (blocked) return blocked;
  try {
    const auth = await requireAdminFinanceCommissionsAccess(req);
    if (!auth.ok) return auth.response;
    const { supabase, user } = auth;
    const { id } = await params;

    const updateRes = await supabase
      .from("sales_objectives")
      .update({
        status: "cancelled",
        updated_by: user.id,
        updated_by_name: getUserDisplayName(user),
      })
      .eq("id", id)
      .select("id")
      .maybeSingle();

    if (updateRes.error || !updateRes.data) {
      return NextResponse.json(
        { error: updateRes.error?.message ?? "Annulation impossible." },
        { status: 400 }
      );
    }

    await supabase
      .from("commission_entries")
      .update({ status: "cancelled" })
      .eq("objective_id", id)
      .in("status", ["estimated", "pending_validation"]);

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur annulation." },
      { status: 500 }
    );
  }
}
