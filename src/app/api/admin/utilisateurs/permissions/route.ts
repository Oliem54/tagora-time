import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { authorizeHororaDirectoryReader } from "@/app/lib/auth/horora-authorized-module-directory-client.shared";
import { refuseHororaPermissionSectionWrite } from "@/app/lib/auth/horora-authorized-module-directory.shared";

export const dynamic = "force-dynamic";

/**
 * User Central does not persist permission checkboxes.
 * V1 pointage follows the separate local employe membership procedure.
 */
export async function POST(req: NextRequest) {
  const authenticated = await getAuthenticatedRequestUser(req);
  if (!authenticated.user) {
    return NextResponse.json(
      { success: false, recorded: false, writes: 0, error: "Non authentifié." },
      { status: 401 }
    );
  }
  if (!authorizeHororaDirectoryReader(authenticated.role)) {
    return NextResponse.json(
      { success: false, recorded: false, writes: 0, error: "Accès refusé." },
      { status: 403 }
    );
  }

  const body = (await req.json().catch(() => null)) as { sectionId?: unknown } | null;
  const sectionId = typeof body?.sectionId === "string" ? body.sectionId : "";
  const refusal = refuseHororaPermissionSectionWrite(sectionId);
  return NextResponse.json(
    {
      success: false,
      recorded: false,
      writes: 0,
      code: refusal.code,
      error: refusal.error,
    },
    { status: refusal.status }
  );
}
