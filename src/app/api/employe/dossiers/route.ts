import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { hasUserPermission } from "@/app/lib/auth/permissions";
import { assertEmployeAssignedToLivraison } from "@/app/lib/livraisons/livraison-access.server";
import { recordedCompaniesForUser } from "@/app/lib/livraisons/session-company-scope.server";
import { deliveryCompanyDenied } from "@/app/lib/livraisons/session-company-scope.shared";
import {
  dualWriteDossierIntervention,
  getChauffeurCompanyKey,
  getChauffeurIdForAuthUser,
} from "@/app/lib/app-alerts-dual-write.server";
import { listOwnedDossierCards, requireOwnedDossierAccess } from "@/app/lib/employe-dossiers.server";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const access = await requireOwnedDossierAccess(req);
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }
    const dossiers = await listOwnedDossierCards(access.admin, access.user.id);
    return NextResponse.json({ dossiers });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user, role } = await getAuthenticatedRequestUser(req);

    if (!user) {
      return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
    }

    if (role !== "employe" && role !== "direction" && role !== "admin") {
      return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
    }

    if (!hasUserPermission(user, "dossiers")) {
      return NextResponse.json({ error: "Permission dossiers requise." }, { status: 403 });
    }

    const body = (await req.json()) as {
      nom?: unknown;
      client?: unknown;
      description?: unknown;
      livraison_id?: unknown;
    };

    const nom = typeof body.nom === "string" ? body.nom.trim() : "";
    const client = typeof body.client === "string" ? body.client.trim() : "";
    const description = typeof body.description === "string" ? body.description : "";

    if (!nom) {
      return NextResponse.json({ error: "Référence liée requise." }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const livraisonId = Number(body.livraison_id);
    const linkLivraison = Number.isInteger(livraisonId) && livraisonId > 0;
    if (linkLivraison) {
      const livraison = await admin
        .from("livraisons_planifiees")
        .select("id, chauffeur_id, company_context")
        .eq("id", livraisonId)
        .maybeSingle();
      if (livraison.error || !livraison.data) {
        return NextResponse.json({ error: "Livraison introuvable pour le lien." }, { status: 404 });
      }
      if (
        deliveryCompanyDenied(
          (livraison.data as { company_context?: string | null }).company_context,
          recordedCompaniesForUser(user)
        )
      ) {
        return NextResponse.json({ error: "Livraison hors entreprise." }, { status: 403 });
      }
      if (role === "employe") {
        const assigned = await assertEmployeAssignedToLivraison(admin, user.id, livraison.data);
        if (!assigned.ok) {
          return NextResponse.json({ error: assigned.message }, { status: 403 });
        }
      }
    }

    const { data: inserted, error: insertError } = await admin
      .from("dossiers")
      .insert({
        nom,
        client: client || null,
        description,
        statut: "Nouveau",
        user_id: user.id,
      })
      .select("id")
      .single<{ id: number }>();

    if (insertError || !inserted?.id) {
      return NextResponse.json(
        { error: insertError?.message ?? "Insertion impossible." },
        { status: 400 }
      );
    }

    const employeeId = await getChauffeurIdForAuthUser(admin, user.id);
    const companyKey = employeeId ? await getChauffeurCompanyKey(admin, employeeId) : null;

    try {
      await dualWriteDossierIntervention({
        supabase: admin,
        dossierId: inserted.id,
        description,
        nom,
        client: client || null,
        employeeId,
        companyKey,
      });
    } catch (e) {
      console.warn("[app_alerts] dossiers dual-write", e);
    }

    if (linkLivraison) {
      const linked = await admin
        .from("livraisons_planifiees")
        .update({ dossier_id: inserted.id })
        .eq("id", livraisonId);
      if (linked.error) {
        return NextResponse.json({ error: linked.error.message }, { status: 400 });
      }
    }

    return NextResponse.json({ success: true, id: inserted.id });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur." },
      { status: 500 }
    );
  }
}
