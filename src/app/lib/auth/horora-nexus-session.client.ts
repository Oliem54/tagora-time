/**
 * Browser calls to HORORA APIs authenticate from the Nexus-brokered cookie.
 * Do not require a Supabase Auth JWT in the browser.
 */

import {
  HORORA_LOGIN_DENIED_PATH,
  isLocalHostname,
  NEXUS_PUBLIC_LOGIN_URL,
  resolveHororaNexusLoginTarget,
} from "@/app/lib/canonical-domains";
import { HORORA_LOCAL_FIXTURE_COOKIE_NAME } from "@/app/lib/auth/horora-local-nexus-fixture";

let nexusReconnectStarted = false;

/** One navigation to Nexus login. Later 401 responses do not start another. */
export function reconnectHororaNexusLoginOnce(): boolean {
  if (nexusReconnectStarted) return false;
  nexusReconnectStarted = true;
  assignHororaModuleLogin(NEXUS_PUBLIC_LOGIN_URL);
  return true;
}

export function hororaNexusReconnectHasStarted(): boolean {
  return nexusReconnectStarted;
}

export function resetHororaNexusReconnectForTests(): void {
  nexusReconnectStarted = false;
}

export function hororaNexusSessionRequestInit(init: RequestInit = {}): RequestInit {
  const headers = new Headers(init.headers);
  headers.delete("Authorization");
  return {
    cache: "no-store",
    ...init,
    headers,
    credentials: "same-origin",
  };
}

export function isMissingHororaNexusSessionStatus(status: number): boolean {
  return status === 401;
}

export function isBrowserLocalNexusFixture(): boolean {
  if (typeof document === "undefined" || typeof window === "undefined") return false;
  if (!isLocalHostname(window.location.hostname)) return false;
  const needle = `${HORORA_LOCAL_FIXTURE_COOKIE_NAME}=1`;
  return document.cookie.split(";").some((part) => part.trim() === needle);
}

export function assignHororaModuleLogin(_ignoredLoginUrl?: string): void {
  if (typeof window === "undefined") return;
  if (isBrowserLocalNexusFixture()) return;
  const decision = resolveHororaNexusLoginTarget({ hostname: window.location.hostname });
  window.location.assign(
    decision.action === "redirect" ? decision.location : HORORA_LOGIN_DENIED_PATH
  );
}

export function redirectToNexusLoginIfUnauthenticated(status: number): boolean {
  if (!isMissingHororaNexusSessionStatus(status)) {
    return false;
  }
  if (isBrowserLocalNexusFixture()) {
    return false;
  }
  assignHororaModuleLogin();
  return true;
}

export async function fetchHororaNexusSession(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const response = await fetch(input, hororaNexusSessionRequestInit(init));
  if (redirectToNexusLoginIfUnauthenticated(response.status)) {
    throw new Error("Authentification Nexus requise.");
  }
  return response;
}
