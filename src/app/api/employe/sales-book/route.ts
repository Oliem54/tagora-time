import { NextRequest, NextResponse } from "next/server";
import {
  loadEmployeeSalesBookObjectives,
  requireEmployeSalesBookAccess,
} from "@/app/lib/commissions/sales-book-grants.server";
import { localE2eEmployeeBook } from "@/app/lib/auth/local-e2e-respond.server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const local = await localE2eEmployeeBook(req);
  if (local) return local;
  try {
    const auth = await requireEmployeSalesBookAccess(req);
    if (!auth.ok) return auth.response;

    const objectives = await loadEmployeeSalesBookObjectives(auth.supabase, auth.chauffeurId);

    return NextResponse.json({
      chauffeur_id: auth.chauffeurId,
      objectives,
      read_only: true,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur livre de ventes." },
      { status: 500 }
    );
  }
}
