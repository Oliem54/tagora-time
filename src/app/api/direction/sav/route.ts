import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { hasUserPermission } from "@/app/lib/auth/permissions";
import {
  deliveryIdDenied,
  recordedCompaniesForUser,
} from "@/app/lib/livraisons/session-company-scope.server";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { user, role } = await getAuthenticatedRequestUser(req);
    if (!user) {
      return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
    }
    if (!hasUserPermission(user, "livraisons", role)) {
      return NextResponse.json({ error: "Permission livraisons requise." }, { status: 403 });
    }
    const admin = createAdminSupabaseClient();
    const companies = recordedCompaniesForUser(user);
    const rows = await admin
      .from("service_cases")
      .select("id, livraison_id, incident_id, status, summary, created_at")
      .order("created_at", { ascending: false })
      .limit(80);
    if (rows.error) {
      return NextResponse.json({ error: rows.error.message }, { status: 400 });
    }
    const visible = [];
    for (const row of rows.data ?? []) {
      const livraisonId = Number((row as { livraison_id?: unknown }).livraison_id);
      if (
        Number.isFinite(livraisonId) &&
        livraisonId > 0 &&
        (await deliveryIdDenied(admin, livraisonId, companies))
      ) {
        continue;
      }
      visible.push(row);
    }
    return NextResponse.json({ tickets: visible });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur." },
      { status: 500 }
    );
  }
}
