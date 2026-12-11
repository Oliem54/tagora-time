import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { hasUserPermission } from "@/app/lib/auth/permissions";
import { getChauffeurIdForAuthUser } from "@/app/lib/app-alerts-dual-write.server";
import { loadAuthorizedWriteCompanies } from "@/app/lib/livraisons/session-company-scope.server";
import { resolveAuthorizedWriteCompany } from "@/app/lib/livraisons/session-company-scope.shared";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { user, role, organizationId } = await getAuthenticatedRequestUser(req);
    if (!user) {
      return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
    }
    if (role !== "direction" && role !== "admin") {
      return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
    }
    if (!hasUserPermission(user, "terrain", role)) {
      return NextResponse.json({ error: "Permission terrain requise." }, { status: 403 });
    }
    const companies = await loadAuthorizedWriteCompanies(user, organizationId);
    return NextResponse.json({ companies });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user, role, organizationId } = await getAuthenticatedRequestUser(req);
    if (!user) {
      return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
    }
    if (role !== "direction" && role !== "admin") {
      return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
    }
    if (!hasUserPermission(user, "terrain", role)) {
      return NextResponse.json({ error: "Permission terrain requise." }, { status: 403 });
    }
    const body = (await req.json().catch(() => null)) as {
      client?: unknown;
      date_sortie?: unknown;
      notes?: unknown;
      livraison_id?: unknown;
      dossier_id?: unknown;
      company_context?: unknown;
    } | null;
    const client = typeof body?.client === "string" ? body.client.trim() : "";
    const dateSortie = typeof body?.date_sortie === "string" ? body.date_sortie.trim().slice(0, 10) : "";
    if (!client || !/^\d{4}-\d{2}-\d{2}$/.test(dateSortie)) {
      return NextResponse.json({ error: "Client et date de sortie requis." }, { status: 400 });
    }
    const companyDecision = resolveAuthorizedWriteCompany(
      await loadAuthorizedWriteCompanies(user, organizationId),
      typeof body?.company_context === "string" ? body.company_context : ""
    );
    if (!companyDecision.ok) {
      return NextResponse.json({ error: companyDecision.error }, { status: companyDecision.status });
    }
    const companyContext = companyDecision.company;
    const admin = createAdminSupabaseClient();
    const livraisonId = Number(body?.livraison_id);
    const dossierId = Number(body?.dossier_id);
    const inserted = await admin
      .from("sorties_terrain")
      .insert({
        client,
        date_sortie: dateSortie,
        notes: typeof body?.notes === "string" ? body.notes.trim() || null : null,
        statut: "ouverte",
        user_id: user.id,
        company_context: companyContext,
        chauffeur_id: await getChauffeurIdForAuthUser(admin, user.id),
        livraison_id: Number.isInteger(livraisonId) && livraisonId > 0 ? livraisonId : null,
        dossier_id: Number.isInteger(dossierId) && dossierId > 0 ? dossierId : null,
      })
      .select("id")
      .maybeSingle();
    if (inserted.error || !inserted.data) {
      return NextResponse.json({ error: inserted.error?.message ?? "Création impossible." }, { status: 400 });
    }
    return NextResponse.json({ success: true, id: (inserted.data as { id: number }).id }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur." },
      { status: 500 }
    );
  }
}
