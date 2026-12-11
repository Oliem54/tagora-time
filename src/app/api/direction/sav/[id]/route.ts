import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { hasUserPermission } from "@/app/lib/auth/permissions";
import {
  deliveryIdDenied,
  recordedCompaniesForUser,
} from "@/app/lib/livraisons/session-company-scope.server";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";

export const dynamic = "force-dynamic";

const STATUSES = ["draft", "queued", "failed", "closed"] as const;

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const { user, role } = await getAuthenticatedRequestUser(req);
    if (!user) {
      return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
    }
    if (role !== "direction" && role !== "admin") {
      return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
    }
    if (!hasUserPermission(user, "livraisons", role)) {
      return NextResponse.json({ error: "Permission livraisons requise." }, { status: 403 });
    }
    const id = (await ctx.params).id?.trim();
    const body = (await req.json().catch(() => null)) as { status?: unknown } | null;
    const status = typeof body?.status === "string" ? body.status.trim() : "";
    if (!STATUSES.includes(status as (typeof STATUSES)[number])) {
      return NextResponse.json({ error: "Statut SAV invalide." }, { status: 400 });
    }
    const admin = createAdminSupabaseClient();
    const current = await admin
      .from("service_cases")
      .select("id, livraison_id, status")
      .eq("id", id)
      .maybeSingle();
    if (current.error || !current.data) {
      return NextResponse.json({ error: "Ticket introuvable." }, { status: 404 });
    }
    const livraisonId = Number((current.data as { livraison_id?: unknown }).livraison_id);
    if (
      Number.isFinite(livraisonId) &&
      livraisonId > 0 &&
      (await deliveryIdDenied(admin, livraisonId, recordedCompaniesForUser(user)))
    ) {
      return NextResponse.json({ error: "Accès refusé pour cette entreprise." }, { status: 403 });
    }
    const updated = await admin
      .from("service_cases")
      .update({ status })
      .eq("id", id)
      .select("id, status")
      .maybeSingle();
    if (updated.error || !updated.data) {
      return NextResponse.json({ error: updated.error?.message ?? "Mise à jour impossible." }, { status: 400 });
    }
    return NextResponse.json({ ticket: updated.data });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur." },
      { status: 500 }
    );
  }
}
