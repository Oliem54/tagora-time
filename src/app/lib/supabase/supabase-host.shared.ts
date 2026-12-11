export const HORORA_PRODUCTION_SUPABASE_HOST =
  "qcgvzdlfsxybrmloijpt.supabase.co" as const;
export const HORORA_STAGING_SUPABASE_HOST =
  "qokyobcvplzufshydhih.supabase.co" as const;
export const HORORA_PRODUCTION_SUPABASE_URL =
  `https://${HORORA_PRODUCTION_SUPABASE_HOST}` as const;

/**
 * Vercel marks the production target of every project as VERCEL_ENV=production.
 * These two projects are never the HORORA Production database.
 * Kept here to avoid a cycle with canonical-domains.
 */
export const HORORA_STAGING_VERCEL_PROJECT_ID =
  "prj_61wz0EOK67aYgjXulY4Tfu1ejDeY" as const;
export const HORORA_PREMIUM_PREVIEW_VERCEL_PROJECT_ID =
  "prj_mVputPj7ihXM4PxhFPhtEKL2jSFr" as const;

const HORORA_NON_PRODUCTION_VERCEL_PROJECT_IDS = new Set<string>([
  HORORA_STAGING_VERCEL_PROJECT_ID,
  HORORA_PREMIUM_PREVIEW_VERCEL_PROJECT_ID,
]);

export function readSupabaseHostname(
  url: string | null | undefined
): string | null {
  const raw = typeof url === "string" ? url.trim() : "";
  if (!raw) return null;
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isHororaProductionRuntime(
  env: {
    NODE_ENV?: string;
    VERCEL_ENV?: string;
    VERCEL_PROJECT_ID?: string;
  } = process.env
): boolean {
  const projectId = env.VERCEL_PROJECT_ID?.trim() ?? "";
  if (HORORA_NON_PRODUCTION_VERCEL_PROJECT_IDS.has(projectId)) {
    return false;
  }
  return env.VERCEL_ENV === "production";
}

/**
 * Production HORORA must never call the staging Supabase project.
 * The production host is public configuration, not a secret.
 */
export function resolveHororaRuntimeSupabaseUrl(
  configured: string | null | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL,
  env: NodeJS.ProcessEnv = process.env
): string {
  const trimmed = typeof configured === "string" ? configured.trim() : "";
  if (isHororaProductionRuntime(env)) {
    const host = readSupabaseHostname(trimmed);
    if (!host || host === HORORA_STAGING_SUPABASE_HOST) {
      return HORORA_PRODUCTION_SUPABASE_URL;
    }
    if (host !== HORORA_PRODUCTION_SUPABASE_HOST) {
      throw new Error("Production HORORA refused unknown Supabase host");
    }
    return trimmed;
  }
  const projectId = env.VERCEL_PROJECT_ID?.trim() ?? "";
  if (HORORA_NON_PRODUCTION_VERCEL_PROJECT_IDS.has(projectId)) {
    const host = readSupabaseHostname(trimmed);
    if (!host) {
      throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL");
    }
    if (host === HORORA_PRODUCTION_SUPABASE_HOST) {
      throw new Error("Staging HORORA refused the production Supabase host");
    }
    if (host !== HORORA_STAGING_SUPABASE_HOST) {
      throw new Error("Staging HORORA refused unknown Supabase host");
    }
    return trimmed;
  }
  if (!trimmed) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL");
  }
  return trimmed;
}
