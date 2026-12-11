import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  HORORA_PREMIUM_PREVIEW_VERCEL_PROJECT_ID as CANONICAL_PREMIUM_PREVIEW_PROJECT_ID,
  HORORA_STAGING_VERCEL_PROJECT_ID as CANONICAL_STAGING_PROJECT_ID,
} from "@/app/lib/canonical-domains";
import {
  HORORA_LOCAL_FIXTURE_SUPABASE_URL,
  HORORA_PREMIUM_PREVIEW_VERCEL_PROJECT_ID,
  HORORA_PRODUCTION_SUPABASE_HOST,
  HORORA_PRODUCTION_SUPABASE_URL,
  HORORA_STAGING_SUPABASE_HOST,
  HORORA_STAGING_VERCEL_PROJECT_ID,
  resolveBrowserSupabaseConfig,
  resolveHororaRuntimeSupabaseUrl,
} from "@/app/lib/supabase/supabase-host.shared";

function runtimeEnv(
  vercelEnv: string,
  projectId?: string
): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    VERCEL_ENV: vercelEnv,
    ...(projectId ? { VERCEL_PROJECT_ID: projectId } : {}),
  };
}

describe("resolveHororaRuntimeSupabaseUrl", () => {
  it("never lets Production call the staging Supabase host", () => {
    expect(
      resolveHororaRuntimeSupabaseUrl(
        `https://${HORORA_STAGING_SUPABASE_HOST}`,
        runtimeEnv("production")
      )
    ).toBe(HORORA_PRODUCTION_SUPABASE_URL);
    expect(
      resolveHororaRuntimeSupabaseUrl(undefined, runtimeEnv("production"))
    ).toBe(HORORA_PRODUCTION_SUPABASE_URL);
  });

  it("keeps a non-production configured URL", () => {
    expect(
      resolveHororaRuntimeSupabaseUrl(
        `https://${HORORA_STAGING_SUPABASE_HOST}`,
        runtimeEnv("preview")
      )
    ).toBe(`https://${HORORA_STAGING_SUPABASE_HOST}`);
  });

  it("keeps the staging project on its staging database when Vercel marks that target production", () => {
    expect(HORORA_STAGING_VERCEL_PROJECT_ID).toBe(CANONICAL_STAGING_PROJECT_ID);
    expect(HORORA_PREMIUM_PREVIEW_VERCEL_PROJECT_ID).toBe(
      CANONICAL_PREMIUM_PREVIEW_PROJECT_ID
    );
    const env = runtimeEnv("production", HORORA_STAGING_VERCEL_PROJECT_ID);
    expect(
      resolveHororaRuntimeSupabaseUrl(
        `https://${HORORA_STAGING_SUPABASE_HOST}`,
        env
      )
    ).toBe(`https://${HORORA_STAGING_SUPABASE_HOST}`);
    expect(() =>
      resolveHororaRuntimeSupabaseUrl(HORORA_PRODUCTION_SUPABASE_URL, env)
    ).toThrow("Staging HORORA refused the production Supabase host");
    expect(() => resolveHororaRuntimeSupabaseUrl("", env)).toThrow(
      "Missing NEXT_PUBLIC_SUPABASE_URL"
    );
  });

  it("refuses an unknown Production Supabase host", () => {
    expect(() =>
      resolveHororaRuntimeSupabaseUrl(
        "https://example.supabase.co",
        runtimeEnv("production")
      )
    ).toThrow("Production HORORA refused unknown Supabase host");
  });
});

describe("local fixture browser supabase", () => {
  it("renders without a Staging or Production key and still refuses Production", () => {
    expect(
      resolveBrowserSupabaseConfig({
        url: "",
        anonKey: "",
        publishableKey: "",
        fixture: "true",
        env: { NODE_ENV: "development" },
      })
    ).toMatchObject({ url: HORORA_LOCAL_FIXTURE_SUPABASE_URL });
    expect(() =>
      resolveBrowserSupabaseConfig({
        url: HORORA_PRODUCTION_SUPABASE_URL,
        anonKey: "anon",
        publishableKey: "",
        fixture: "true",
        env: { NODE_ENV: "development" },
      })
    ).toThrow("refuse l'hôte Production");
    expect(
      resolveBrowserSupabaseConfig({
        url: "",
        anonKey: "",
        publishableKey: "",
        fixture: "true",
        env: { NODE_ENV: "development", VERCEL_ENV: "production" },
      }).url
    ).toBe(HORORA_LOCAL_FIXTURE_SUPABASE_URL);
  });

  it("keeps the fixture cookie path for the browser bundle", () => {
    const source = readFileSync(
      new URL("./client.ts", import.meta.url),
      "utf8"
    );
    expect(source).toContain("isBrowserLocalNexusFixture()");
    expect(source).toContain("isLocalHostname(window.location.hostname)");
  });
});
