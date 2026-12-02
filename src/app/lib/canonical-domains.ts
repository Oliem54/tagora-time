/**
 * Source de vérité locale DEC-015 (ADR-0004 / VALD-093).
 * `app.tagora.ca` est réservé à Nexus — ne jamais l’utiliser comme domaine TAGORA Time.
 */

import {
  HORORA_STAGING_SUPABASE_HOST,
} from "@/app/lib/supabase/supabase-host.shared";

export const CANONICAL_PRODUCTION_ORIGIN = "https://time.tagora.ca" as const;
export const CANONICAL_STAGING_ORIGIN = "https://time.staging.tagora.ca" as const;

export const CANONICAL_PRODUCTION_HOSTNAME = "time.tagora.ca" as const;
export const CANONICAL_STAGING_HOSTNAME = "time.staging.tagora.ca" as const;

/** Réservé Nexus — hors périmètre TAGORA Time. */
export const NEXUS_PUBLIC_ORIGIN = "https://app.tagora.ca" as const;
export const NEXUS_PUBLIC_HOSTNAME = "app.tagora.ca" as const;
export const NEXUS_PUBLIC_LOGIN_PATH = "/login" as const;
export const NEXUS_PUBLIC_LOGIN_URL =
  `${NEXUS_PUBLIC_ORIGIN}${NEXUS_PUBLIC_LOGIN_PATH}` as const;
export const NEXUS_PUBLIC_MODULES_PATH = "/modules" as const;
export const NEXUS_PUBLIC_MODULES_URL =
  `${NEXUS_PUBLIC_ORIGIN}${NEXUS_PUBLIC_MODULES_PATH}` as const;

/** Portail Nexus Staging. Jamais une cible de Production. */
export const NEXUS_STAGING_PUBLIC_ORIGIN =
  "https://tagora-nexus-staging.vercel.app" as const;
export const NEXUS_STAGING_LOGIN_URL =
  `${NEXUS_STAGING_PUBLIC_ORIGIN}${NEXUS_PUBLIC_LOGIN_PATH}` as const;

/** Alias stable du projet Vercel tagora-time-staging. */
export const HORORA_STAGING_VERCEL_HOSTNAME =
  "tagora-time-staging.vercel.app" as const;
export const HORORA_STAGING_VERCEL_PROJECT_ID =
  "prj_61wz0EOK67aYgjXulY4Tfu1ejDeY" as const;
export const HORORA_PRODUCTION_VERCEL_PROJECT_ID =
  "prj_VyucPe8kxHo8VMSfwiM75V4IX8du" as const;
/** Projet Vercel dédié tagora-time-premium-preview. Jamais Staging officiel ni Production. */
export const HORORA_PREMIUM_PREVIEW_VERCEL_PROJECT_ID =
  "prj_mVputPj7ihXM4PxhFPhtEKL2jSFr" as const;
/** Émetteur du handoff Nexus Staging. Jamais app.tagora.ca. */
export const NEXUS_STAGING_HANDOFF_ISSUER = "https://app.staging.tagora.ca" as const;
export const NEXUS_STAGING_HANDOFF_JWKS_URL =
  "https://app.staging.tagora.ca/.well-known/jwks.json" as const;
/** Refus local. Aucune redirection vers le portail Production. */
export const HORORA_LOGIN_DENIED_PATH = "/auth/nexus/denied" as const;

export type HororaNexusLoginEnvironment = {
  readonly hostname: string | null | undefined;
  readonly vercelEnv?: string | null;
  readonly vercelProjectId?: string | null;
  readonly supabaseUrl?: string | null;
  readonly supabaseAnonKey?: string | null;
  readonly supabaseServiceRoleKey?: string | null;
  readonly nexusIssuer?: string | null;
  readonly nexusJwksUrl?: string | null;
};

export type HororaNexusLoginDecision =
  | {
      readonly action: "redirect";
      readonly environment: "production";
      readonly location: typeof NEXUS_PUBLIC_LOGIN_URL;
    }
  | {
      readonly action: "redirect";
      readonly environment: "staging";
      readonly location: typeof NEXUS_STAGING_LOGIN_URL;
    }
  | {
      readonly action: "deny";
      readonly reason: "unknown_host" | "contradictory_environment";
    };

export function isHororaStagingProjectHostname(
  hostname: string | null | undefined
): boolean {
  const host = normalizeHostname(hostname);
  if (!host) return false;
  if (host === HORORA_STAGING_VERCEL_HOSTNAME) return true;
  return host.startsWith("tagora-time-staging-") && host.endsWith(".vercel.app");
}

const PREMIUM_PREVIEW_HOST =
  /^tagora-time-premium-preview-[a-z0-9]{8,32}-oliem54s-projects\.vercel\.app$/;
const STAGING_SUPABASE_PROJECT_REF = HORORA_STAGING_SUPABASE_HOST.split(".")[0] ?? "";

/**
 * Hôte de déploiement du seul projet tagora-time-premium-preview.
 * Un seul libellé, le suffixe d'équipe fixe, aucune wildcard *.vercel.app.
 */
export function isHororaPremiumPreviewHostname(
  hostname: string | null | undefined
): boolean {
  const host = normalizeHostname(hostname);
  if (!host || host.includes("*") || host.includes("..")) return false;
  if (host.split(".").length !== 3) return false;
  return PREMIUM_PREVIEW_HOST.test(host);
}

function exactHttpsOrigin(value: string | null | undefined): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    if (url.username || url.password || url.port || url.search || url.hash) return null;
    if (url.pathname !== "/" && url.pathname !== "") return null;
    return url.origin;
  } catch {
    return null;
  }
}

function isOfficialStagingJwks(value: string | null | undefined): boolean {
  const raw = String(value ?? "").trim();
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return (
      url.origin === NEXUS_STAGING_HANDOFF_ISSUER &&
      url.pathname === "/.well-known/jwks.json" &&
      url.username === "" &&
      url.password === "" &&
      url.port === "" &&
      url.search === "" &&
      url.hash === ""
    );
  } catch {
    return false;
  }
}

function supabaseJwtRef(token: string | null | undefined): string {
  const part = String(token ?? "").split(".")[1] ?? "";
  if (!part) return "";
  try {
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const payload = JSON.parse(atob(padded)) as { ref?: unknown };
    return typeof payload.ref === "string" ? payload.ref : "";
  } catch {
    return "";
  }
}

function isStagingSupabaseUrl(value: string | null | undefined): boolean {
  const raw = String(value ?? "").trim();
  if (!raw) return false;
  try {
    return new URL(raw).hostname.toLowerCase() === HORORA_STAGING_SUPABASE_HOST;
  } catch {
    return false;
  }
}

function isPremiumPreviewAdmissionComplete(input: HororaNexusLoginEnvironment): boolean {
  if ((input.vercelEnv ?? "").trim().toLowerCase() !== "preview") return false;
  if ((input.vercelProjectId ?? "").trim() !== HORORA_PREMIUM_PREVIEW_VERCEL_PROJECT_ID) {
    return false;
  }
  if (!isStagingSupabaseUrl(input.supabaseUrl)) return false;
  if (supabaseJwtRef(input.supabaseAnonKey) !== STAGING_SUPABASE_PROJECT_REF) return false;
  if (supabaseJwtRef(input.supabaseServiceRoleKey) !== STAGING_SUPABASE_PROJECT_REF) return false;
  if (exactHttpsOrigin(input.nexusIssuer) !== NEXUS_STAGING_HANDOFF_ISSUER) return false;
  if (!isOfficialStagingJwks(input.nexusJwksUrl)) return false;
  return true;
}

/**
 * Session mint for the dedicated Premium preview only.
 * The global flag stays closed. Production, official Staging, and unknown
 * environments cannot use this path.
 */
export function isDedicatedPremiumPreviewSessionMintAdmitted(
  env: Readonly<Record<string, string | undefined>>
): boolean {
  const deploymentHost = String(env.VERCEL_URL ?? "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .split("/")[0];
  if (!isHororaPremiumPreviewHostname(deploymentHost)) return false;
  return isPremiumPreviewAdmissionComplete({
    hostname: deploymentHost,
    vercelEnv: env.VERCEL_ENV,
    vercelProjectId: env.VERCEL_PROJECT_ID,
    supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
    supabaseAnonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    supabaseServiceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
    nexusIssuer: env.NEXUS_HANDOFF_ISSUER,
    nexusJwksUrl: env.NEXUS_HANDOFF_JWKS_URL,
  });
}

/**
 * Production reste sur app.tagora.ca.
 * Le projet Staging et ses previews vont vers Nexus Staging.
 * La Preview Premium dédiée n'est admise que vers Nexus Staging, avec les cinq preuves.
 * Un hôte inconnu ou une combinaison hôte/projet/environnement contradictoire est refusé.
 */
export function resolveHororaNexusLoginTarget(
  input: HororaNexusLoginEnvironment
): HororaNexusLoginDecision {
  const host = normalizeHostname(input.hostname);
  const projectId = input.vercelProjectId?.trim() || null;
  const vercelEnv = input.vercelEnv?.trim().toLowerCase() || null;
  if (!host) return { action: "deny", reason: "unknown_host" };

  const productionHost = host === CANONICAL_PRODUCTION_HOSTNAME;
  const stagingHost = isHororaStagingProjectHostname(host);
  const premiumPreviewHost = isHororaPremiumPreviewHostname(host);
  if (
    (productionHost && stagingHost) ||
    (productionHost && premiumPreviewHost) ||
    (stagingHost && premiumPreviewHost)
  ) {
    return { action: "deny", reason: "contradictory_environment" };
  }

  if (productionHost) {
    if (projectId && projectId !== HORORA_PRODUCTION_VERCEL_PROJECT_ID) {
      return { action: "deny", reason: "contradictory_environment" };
    }
    if (vercelEnv && vercelEnv !== "production") {
      return { action: "deny", reason: "contradictory_environment" };
    }
    return {
      action: "redirect",
      environment: "production",
      location: NEXUS_PUBLIC_LOGIN_URL,
    };
  }

  if (stagingHost) {
    if (projectId && projectId !== HORORA_STAGING_VERCEL_PROJECT_ID) {
      return { action: "deny", reason: "contradictory_environment" };
    }
    if (vercelEnv === "development") {
      return { action: "deny", reason: "contradictory_environment" };
    }
    return {
      action: "redirect",
      environment: "staging",
      location: NEXUS_STAGING_LOGIN_URL,
    };
  }

  if (premiumPreviewHost) {
    if (!isPremiumPreviewAdmissionComplete(input)) {
      return { action: "deny", reason: "contradictory_environment" };
    }
    return {
      action: "redirect",
      environment: "staging",
      location: NEXUS_STAGING_LOGIN_URL,
    };
  }

  return { action: "deny", reason: "unknown_host" };
}

export function hororaLoginLocationForDecision(
  decision: HororaNexusLoginDecision
): string {
  return decision.action === "redirect" ? decision.location : HORORA_LOGIN_DENIED_PATH;
}

/** Point d’entrée connexion standard DEC-015. */
export const LOGIN_STANDARD_PATH = "/login" as const;

/**
 * Hub applicatif TAGORA Time (choix employé / direction).
 * DEC-015 : `/login` redirige ici en un seul hop (plus via `/connexion`).
 * `/connexion` reste un alias qui redirige aussi vers `/`.
 */
export const LOGIN_STANDARD_TARGET_PATH = "/" as const;

export function normalizeHostname(
  hostname: string | null | undefined
): string | null {
  const host = String(hostname ?? "")
    .trim()
    .toLowerCase()
    .split(":")[0]
    ?.trim();
  return host || null;
}

/** Production Time uniquement — pas `*.tagora.ca` générique. */
export function isCanonicalProductionHostname(
  hostname: string | null | undefined
): boolean {
  return normalizeHostname(hostname) === CANONICAL_PRODUCTION_HOSTNAME;
}

/** Staging Time canonique — jamais Production. */
export function isCanonicalStagingHostname(
  hostname: string | null | undefined
): boolean {
  return normalizeHostname(hostname) === CANONICAL_STAGING_HOSTNAME;
}

export function isNexusHostname(hostname: string | null | undefined): boolean {
  return normalizeHostname(hostname) === NEXUS_PUBLIC_HOSTNAME;
}

export function isLocalHostname(hostname: string | null | undefined): boolean {
  const host = normalizeHostname(hostname);
  return host === "localhost" || host === "127.0.0.1";
}

export function isVercelPreviewHostname(
  hostname: string | null | undefined
): boolean {
  const host = normalizeHostname(hostname);
  return Boolean(host?.endsWith(".vercel.app"));
}

/**
 * Construit la cible de `/login` vers le hub `/` sans boucle.
 * Conserve la query string telle quelle (paramètres déjà supportés en amont).
 */
export function buildLoginStandardRedirectPath(
  searchParams?: URLSearchParams | string | null
): string {
  let query = "";
  if (typeof searchParams === "string") {
    const trimmed = searchParams.trim();
    if (trimmed) {
      query = trimmed.startsWith("?") ? trimmed : `?${trimmed}`;
    }
  } else if (searchParams && [...searchParams.keys()].length > 0) {
    query = `?${searchParams.toString()}`;
  }

  const target = `${LOGIN_STANDARD_TARGET_PATH}${query}` || "/";
  if (target === LOGIN_STANDARD_PATH || target.startsWith(`${LOGIN_STANDARD_PATH}?`)) {
    return LOGIN_STANDARD_TARGET_PATH;
  }
  return target === "" ? "/" : target;
}

/**
 * Origine absolue préférée pour la doc / défauts non secrets.
 * Les variables runtime (`NEXT_PUBLIC_APP_URL`, etc.) restent prioritaires ailleurs.
 */
export function resolveCanonicalOriginForEnvironment(
  hostname: string | null | undefined
): typeof CANONICAL_PRODUCTION_ORIGIN | typeof CANONICAL_STAGING_ORIGIN | null {
  if (isCanonicalProductionHostname(hostname)) {
    return CANONICAL_PRODUCTION_ORIGIN;
  }
  if (isCanonicalStagingHostname(hostname)) {
    return CANONICAL_STAGING_ORIGIN;
  }
  return null;
}
