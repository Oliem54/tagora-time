import { NextRequest, NextResponse } from "next/server";
import {
  getUserDisplayName,
  requireAdminFinanceCommissionsAccess,
} from "@/app/api/direction/commissions/_lib";
import { todayIsoLocal } from "@/app/lib/commissions/commissions.shared";
import { recalculateObjectiveCommissions } from "@/app/lib/commissions/recalculate.server";
import { localE2eRefuseExternalWrite } from "@/app/lib/auth/local-e2e-respond.server";

export async function POST(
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
    const result = await recalculateObjectiveCommissions(
      supabase,
      id,
      todayIsoLocal(),
      {
        userId: user.id,
        actorName: getUserDisplayName(user),
      },
      auth.organizationId
    );
    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur recalcul commission." },
      { status: 500 }
    );
  }
}
