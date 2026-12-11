import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { scheduleCancellationPayrollRefusal } from "@/app/lib/effectifs-schedule-cancellation.server";
import {
  appendScheduleRequestHistory,
  listRequestDates,
  mapScheduleRequestRow,
} from "@/app/lib/effectifs-schedule-request.shared";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await getAuthenticatedRequestUser(req);
    if (!user) {
      return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
    }
    const { id } = await ctx.params;
    if (!id) {
      return NextResponse.json({ error: "Identifiant manquant." }, { status: 400 });
    }
    const body = (await req.json().catch(() => null)) as { status?: unknown } | null;
    if (body?.status !== "cancelled") {
      return NextResponse.json({ error: "Seule l'annulation est permise ici." }, { status: 400 });
    }

    const supabase = createAdminSupabaseClient();
    const linkRes = await supabase
      .from("chauffeurs")
      .select("id, nom")
      .eq("auth_user_id", user.id)
      .maybeSingle();
    const employeeId = (linkRes.data as { id?: unknown } | null)?.id;
    if (typeof employeeId !== "number" || !Number.isFinite(employeeId)) {
      return NextResponse.json({ error: "Profil employé non lié." }, { status: 403 });
    }

    const current = await supabase
      .from("effectifs_employee_schedule_requests")
      .select("*")
      .eq("id", id)
      .eq("employee_id", employeeId)
      .maybeSingle();
    if (current.error) {
      return NextResponse.json({ error: current.error.message }, { status: 500 });
    }
    if (!current.data) {
      return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
    }
    const row = current.data as Record<string, unknown>;
    const currentStatus = typeof row.status === "string" ? row.status : "";
    if (currentStatus !== "pending" && currentStatus !== "approved") {
      return NextResponse.json(
        { error: "Seule une demande en attente ou approuvée peut être annulée." },
        { status: 409 }
      );
    }
    const mappedCurrent = mapScheduleRequestRow(row, null);
    const payrollRefusal = await scheduleCancellationPayrollRefusal(
      employeeId,
      mappedCurrent ? listRequestDates(mappedCurrent) : []
    );
    if (payrollRefusal) {
      return NextResponse.json({ error: payrollRefusal }, { status: 409 });
    }
    const currentNote = typeof row.review_note === "string" ? row.review_note : null;
    const updated = await supabase
      .from("effectifs_employee_schedule_requests")
      .update({
        status: "cancelled",
        reviewed_at: new Date().toISOString(),
        review_note: appendScheduleRequestHistory(
          currentNote,
          `${new Date().toISOString().slice(0, 16)} ${currentStatus} -> cancelled (employe)`
        ),
      })
      .eq("id", id)
      .eq("employee_id", employeeId)
      .select("*")
      .maybeSingle();
    if (updated.error || !updated.data) {
      return NextResponse.json(
        { error: updated.error?.message ?? "Annulation impossible." },
        { status: 500 }
      );
    }
    const nom =
      linkRes.data && typeof (linkRes.data as { nom?: unknown }).nom === "string"
        ? (linkRes.data as { nom: string }).nom
        : null;
    return NextResponse.json({
      request: mapScheduleRequestRow(updated.data as Record<string, unknown>, nom),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur annulation." },
      { status: 500 }
    );
  }
}
