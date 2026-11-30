import { NextRequest, NextResponse } from "next/server";
import { isProcessLocalNexusFixtureEnabled } from "@/app/lib/auth/horora-local-nexus-fixture";
import {
  HORORA_LOCAL_E2E_PERSONA_COOKIE,
  parseLocalE2ePersona,
} from "@/app/lib/auth/horora-local-e2e-persona.shared";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!isProcessLocalNexusFixtureEnabled(req.nextUrl.hostname)) {
    return NextResponse.json({ error: "Indisponible." }, { status: 404 });
  }
  const body = (await req.json().catch(() => ({}))) as { persona?: unknown };
  const persona = parseLocalE2ePersona(typeof body.persona === "string" ? body.persona : null);
  if (!persona) {
    return NextResponse.json({ error: "Identite inconnue." }, { status: 400 });
  }
  const response = NextResponse.json({ ok: true, persona });
  response.cookies.set(HORORA_LOCAL_E2E_PERSONA_COOKIE, persona, {
    path: "/",
    sameSite: "lax",
    httpOnly: false,
  });
  return response;
}
