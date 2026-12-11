import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { nexusHandoffEffectifsMutationResponse } from "@/app/api/direction/effectifs/effectifs-mutation-guard.server";
import {
  notifyEmployeeScheduleRequestReviewed,
  type EmployeeNotifyChannelStatus,
} from "@/app/lib/employee-schedule-notify.server";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";
import { scheduleCancellationPayrollRefusal } from "@/app/lib/effectifs-schedule-cancellation.server";
import {
  appendScheduleRequestHistory,
  listRequestDates,
  mapScheduleRequestRow,
} from "@/app/lib/effectifs-schedule-request.shared";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const { user, role, sessionSource, organizationId } = await getAuthenticatedRequestUser(req);
    if (!user || (role !== "direction" && role !== "admin")) {
      return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
    }
    const nexusMutationDenied = nexusHandoffEffectifsMutationResponse(sessionSource);
    if (nexusMutationDenied) return nexusMutationDenied;

    const { id } = await ctx.params;
    if (!id) {
      return NextResponse.json({ error: "Identifiant manquant." }, { status: 400 });
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const status = typeof body?.status === "string" ? body.status.trim() : "";
    if (status !== "approved" && status !== "rejected" && status !== "cancelled") {
      return NextResponse.json({ error: "Statut approuvé, refusé ou annulé requis." }, { status: 400 });
    }

    const supabase = createAdminSupabaseClient();
    const current = await supabase
      .from("effectifs_employee_schedule_requests")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (current.error) {
      return NextResponse.json({ error: current.error.message }, { status: 500 });
    }
    if (!current.data) {
      return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
    }
    const currentStatus = String((current.data as { status?: unknown }).status ?? "");
    const currentNote =
      typeof (current.data as { review_note?: unknown }).review_note === "string"
        ? (current.data as { review_note: string }).review_note
        : null;
    if (status === "cancelled" && currentStatus !== "pending" && currentStatus !== "approved") {
      return NextResponse.json(
        { error: "Seule une demande en attente ou approuvée peut être annulée." },
        { status: 409 }
      );
    }
    if (status === "cancelled") {
      const employeeIdRaw = (current.data as { employee_id?: unknown }).employee_id;
      const employeeId =
        typeof employeeIdRaw === "number" ? employeeIdRaw : Number(employeeIdRaw);
      const mappedCurrent = mapScheduleRequestRow(current.data as Record<string, unknown>, null);
      const fiche = await supabase
        .from("chauffeurs")
        .select("organization_id")
        .eq("id", employeeId)
        .maybeSingle();
      const ficheOrganization =
        typeof (fiche.data as { organization_id?: unknown } | null)?.organization_id === "string"
          ? (fiche.data as { organization_id: string }).organization_id
          : null;
      if (!ficheOrganization || !organizationId || ficheOrganization !== organizationId) {
        return NextResponse.json({ error: "Accès refusé pour cette organisation." }, { status: 403 });
      }
      const payrollRefusal = await scheduleCancellationPayrollRefusal(
        employeeId,
        mappedCurrent ? listRequestDates(mappedCurrent) : []
      );
      if (payrollRefusal) {
        return NextResponse.json({ error: payrollRefusal }, { status: 409 });
      }
    }

    const patch: Record<string, unknown> = {
      status,
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
    };
    if (status === "cancelled") {
      patch.review_note = appendScheduleRequestHistory(
        currentNote,
        `${new Date().toISOString().slice(0, 16)} ${currentStatus} -> cancelled (direction)`
      );
    } else if (typeof body?.review_note === "string" && body.review_note.trim()) {
      patch.review_note = appendScheduleRequestHistory(currentNote, body.review_note.trim());
    }

    const upd = await supabase
      .from("effectifs_employee_schedule_requests")
      .update(patch)
      .eq("id", id)
      .select("*")
      .maybeSingle();

    if (upd.error) {
      return NextResponse.json({ error: upd.error.message }, { status: 500 });
    }
    if (!upd.data) {
      return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
    }

    const row = upd.data as Record<string, unknown>;
    const employeeIdRaw = row.employee_id;
    const employeeId =
      typeof employeeIdRaw === "number"
        ? employeeIdRaw
        : typeof employeeIdRaw === "string"
          ? Number.parseInt(employeeIdRaw, 10)
          : NaN;

    const chauffeurRes = await supabase
      .from("chauffeurs")
      .select("nom, courriel, telephone")
      .eq("id", employeeIdRaw as string | number)
      .maybeSingle();

    const chauffeur = chauffeurRes.data as
      | { nom?: unknown; courriel?: unknown; telephone?: unknown }
      | null
      | undefined;
    const nom =
      chauffeur && typeof chauffeur.nom === "string" ? chauffeur.nom : null;

    const mapped = mapScheduleRequestRow(row, nom);

    type ReviewNotification = {
      emailStatus: EmployeeNotifyChannelStatus;
      smsStatus: EmployeeNotifyChannelStatus;
      approved: boolean;
    };

    let requestReviewNotification: ReviewNotification | undefined;

    if (status !== "cancelled" && Number.isFinite(employeeId) && chauffeur) {
      try {
        const r = await notifyEmployeeScheduleRequestReviewed({
          employeeId,
          nom,
          email: typeof chauffeur.courriel === "string" ? chauffeur.courriel : null,
          phone: typeof chauffeur.telephone === "string" ? chauffeur.telephone : null,
          approved: status === "approved",
        });
        requestReviewNotification = {
          emailStatus: r.emailStatus,
          smsStatus: r.smsStatus,
          approved: status === "approved",
        };
      } catch (notifyErr) {
        const e = notifyErr as { message?: string; code?: string; details?: string; hint?: string };
        console.error("[employee-schedule-notify]", "request_review_notify_unexpected", {
          employeeId,
          message: e?.message,
          code: e?.code,
          details: e?.details,
          hint: e?.hint,
        });
        requestReviewNotification = {
          emailStatus: "failed",
          smsStatus: "failed",
          approved: status === "approved",
        };
      }
    }

    return NextResponse.json({ request: mapped, requestReviewNotification });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur revue demande." },
      { status: 500 }
    );
  }
}
