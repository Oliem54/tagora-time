import { NextResponse } from "next/server";

/**
 * The Nexus handoff cookie is the HORORA session.
 * A direction or admin membership may write Effectifs.
 * The route still refuses every other role. The cookie name is not a refusal.
 */
export function nexusHandoffBlocksEffectifsMutation(
  _sessionSource: string | null | undefined
): boolean {
  return false;
}

export function nexusHandoffEffectifsMutationResponse(
  sessionSource: string | null | undefined
): NextResponse | null {
  if (!nexusHandoffBlocksEffectifsMutation(sessionSource)) return null;
  return NextResponse.json(
    { error: "Modification des effectifs refusée pour cette session." },
    { status: 403 }
  );
}
