import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { authorizeHororaDirectoryReader } from "@/app/lib/auth/horora-authorized-module-directory-client.shared";
import {
  changePersonalPunchAuthorization,
  readPersonalPunchAuthorization,
} from "@/app/lib/auth/horora-personal-punch-grant-admin.server";

export const dynamic = "force-dynamic";

function jsonError(status: number, message: string) {
  return NextResponse.json(
    { success: false, recorded: false, writes: 0, message },
    { status }
  );
}

async function authorizedOrganization(
  req: NextRequest
): Promise<{ organizationId: string; actorAuthUserId: string } | NextResponse> {
  const authenticated = await getAuthenticatedRequestUser(req);
  if (!authenticated.user || !authenticated.organizationId) {
    return jsonError(401, "Non authentifié.");
  }
  if (!authorizeHororaDirectoryReader(authenticated.role)) {
    return jsonError(403, "Accès refusé.");
  }
  return {
    organizationId: authenticated.organizationId,
    actorAuthUserId: authenticated.user.id,
  };
}

export async function GET(req: NextRequest) {
  const auth = await authorizedOrganization(req);
  if (auth instanceof NextResponse) return auth;
  const membershipId = req.nextUrl.searchParams.get("membershipId")?.trim() ?? "";
  if (!membershipId) return jsonError(400, "Appartenance manquante.");
  const outcome = await readPersonalPunchAuthorization({
    membershipId,
    organizationId: auth.organizationId,
  });
  return NextResponse.json(
    {
      success: outcome.ok,
      recorded: false,
      writes: 0,
      code: outcome.code,
      message: outcome.message,
      grantStatus: outcome.grantStatus ?? null,
    },
    { status: outcome.status }
  );
}

export async function POST(req: NextRequest) {
  const auth = await authorizedOrganization(req);
  if (auth instanceof NextResponse) return auth;
  const body = (await req.json().catch(() => null)) as {
    membershipId?: unknown;
    action?: unknown;
  } | null;
  const membershipId = typeof body?.membershipId === "string" ? body.membershipId.trim() : "";
  const action = body?.action === "grant" || body?.action === "revoke" ? body.action : null;
  if (!membershipId || !action) {
    return jsonError(400, "Demande incomplète. Aucune autorisation n'a été écrite.");
  }
  const outcome = await changePersonalPunchAuthorization({
    membershipId,
    organizationId: auth.organizationId,
    actorAuthUserId: auth.actorAuthUserId,
    action,
  });
  return NextResponse.json(
    {
      success: outcome.ok,
      recorded: outcome.recorded,
      writes: outcome.writes,
      code: outcome.code,
      message: outcome.message,
      grantStatus: outcome.grantStatus ?? null,
    },
    { status: outcome.status }
  );
}
