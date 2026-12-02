import { describe, expect, it } from "vitest";
import {
  HORORA_LOGIN_DENIED_PATH,
  HORORA_PREMIUM_PREVIEW_VERCEL_PROJECT_ID,
  HORORA_PRODUCTION_VERCEL_PROJECT_ID,
  HORORA_STAGING_VERCEL_PROJECT_ID,
  NEXUS_PUBLIC_LOGIN_URL,
  NEXUS_STAGING_HANDOFF_ISSUER,
  NEXUS_STAGING_HANDOFF_JWKS_URL,
  NEXUS_STAGING_LOGIN_URL,
  isDedicatedPremiumPreviewSessionMintAdmitted,
  resolveHororaNexusLoginTarget,
} from "@/app/lib/canonical-domains";
import {
  HORORA_PRODUCTION_SUPABASE_URL,
  HORORA_STAGING_SUPABASE_HOST,
} from "@/app/lib/supabase/supabase-host.shared";
import { resolveHororaRequestAccess } from "@/app/lib/auth/horora-session-contract";
import { getLoginPathForRole } from "@/app/lib/auth/roles";
import { loginPathForMissingMfaSession } from "@/app/lib/auth/password-mfa.shared";
import {
  cookieHeaderContainsDomain,
  serializeBrokeredSessionCookie,
} from "@/app/lib/auth/nexus-brokered-session";

const PRODUCTION = {
  hostname: "time.tagora.ca",
  vercelEnv: "production",
  vercelProjectId: HORORA_PRODUCTION_VERCEL_PROJECT_ID,
} as const;

const STAGING_ALIAS = {
  hostname: "tagora-time-staging.vercel.app",
  vercelEnv: "production",
  vercelProjectId: HORORA_STAGING_VERCEL_PROJECT_ID,
} as const;

const STAGING_PREVIEW = {
  hostname: "tagora-time-staging-i1s447br7-oliem54s-projects.vercel.app",
  vercelEnv: "preview",
  vercelProjectId: HORORA_STAGING_VERCEL_PROJECT_ID,
} as const;

const STAGING_SUPABASE_URL = `https://${HORORA_STAGING_SUPABASE_HOST}`;
const STAGING_REF = HORORA_STAGING_SUPABASE_HOST.split(".")[0] ?? "";
const PRODUCTION_REF = "qcgvzdlfsxybrmloijpt";

function unsignedJwt(ref: string): string {
  const payload = btoa(JSON.stringify({ ref }))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  return `e30.${payload}.sig`;
}

const PREMIUM_PREVIEW = {
  hostname: "tagora-time-premium-preview-4msifh143-oliem54s-projects.vercel.app",
  vercelEnv: "preview",
  vercelProjectId: HORORA_PREMIUM_PREVIEW_VERCEL_PROJECT_ID,
  supabaseUrl: STAGING_SUPABASE_URL,
  supabaseAnonKey: unsignedJwt(STAGING_REF),
  supabaseServiceRoleKey: unsignedJwt(STAGING_REF),
  nexusIssuer: NEXUS_STAGING_HANDOFF_ISSUER,
  nexusJwksUrl: NEXUS_STAGING_HANDOFF_JWKS_URL,
} as const;

const PREMIUM_MINT_ENV = {
  VERCEL_ENV: PREMIUM_PREVIEW.vercelEnv,
  VERCEL_PROJECT_ID: PREMIUM_PREVIEW.vercelProjectId,
  VERCEL_URL: PREMIUM_PREVIEW.hostname,
  NEXT_PUBLIC_SUPABASE_URL: PREMIUM_PREVIEW.supabaseUrl,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: PREMIUM_PREVIEW.supabaseAnonKey,
  SUPABASE_SERVICE_ROLE_KEY: PREMIUM_PREVIEW.supabaseServiceRoleKey,
  NEXUS_HANDOFF_ISSUER: PREMIUM_PREVIEW.nexusIssuer,
  NEXUS_HANDOFF_JWKS_URL: PREMIUM_PREVIEW.nexusJwksUrl,
} as const;

describe("HORORA Nexus login routing", () => {
  it("keeps Production on the Production Nexus login", () => {
    expect(resolveHororaNexusLoginTarget(PRODUCTION)).toEqual({
      action: "redirect",
      environment: "production",
      location: NEXUS_PUBLIC_LOGIN_URL,
    });
    expect(
      resolveHororaRequestAccess({
        pathname: "/admin/utilisateurs",
        hasBrokeredSessionCookie: false,
        ...PRODUCTION,
      })
    ).toEqual({ action: "redirect", location: "https://app.tagora.ca/login" });
  });

  it("sends the Staging alias to Nexus Staging", () => {
    expect(resolveHororaNexusLoginTarget(STAGING_ALIAS)).toEqual({
      action: "redirect",
      environment: "staging",
      location: NEXUS_STAGING_LOGIN_URL,
    });
    expect(NEXUS_STAGING_LOGIN_URL).toBe("https://tagora-nexus-staging.vercel.app/login");
  });

  it("sends a tagora-time-staging preview to Nexus Staging", () => {
    expect(resolveHororaNexusLoginTarget(STAGING_PREVIEW)).toEqual({
      action: "redirect",
      environment: "staging",
      location: NEXUS_STAGING_LOGIN_URL,
    });
    expect(getLoginPathForRole("admin", STAGING_PREVIEW.hostname)).toBe(NEXUS_STAGING_LOGIN_URL);
    expect(loginPathForMissingMfaSession("/admin/utilisateurs", STAGING_PREVIEW.hostname)).toBe(
      NEXUS_STAGING_LOGIN_URL
    );
  });

  it("denies an unknown host without a Production redirect", () => {
    for (const hostname of [
      "localhost",
      "time.staging.tagora.ca",
      "tagora-time-j00xn10sc-oliem54s-projects.vercel.app",
      "evil.example",
      null,
    ]) {
      const decision = resolveHororaNexusLoginTarget({ hostname });
      expect(decision.action).toBe("deny");
      if (decision.action === "deny") {
        expect(decision.reason).toBe("unknown_host");
      }
      expect(
        resolveHororaRequestAccess({
          pathname: "/admin/utilisateurs",
          hasBrokeredSessionCookie: false,
          hostname,
        })
      ).toMatchObject({ action: "deny" });
    }
    expect(getLoginPathForRole("employe", "evil.example")).toBe(HORORA_LOGIN_DENIED_PATH);
    expect(getLoginPathForRole("employe", "evil.example")).not.toBe(NEXUS_PUBLIC_LOGIN_URL);
  });

  it("denies a contradictory host and project", () => {
    expect(
      resolveHororaNexusLoginTarget({
        hostname: "time.tagora.ca",
        vercelEnv: "preview",
        vercelProjectId: HORORA_STAGING_VERCEL_PROJECT_ID,
      }).action
    ).toBe("deny");
    expect(
      resolveHororaNexusLoginTarget({
        hostname: "tagora-time-staging.vercel.app",
        vercelEnv: "production",
        vercelProjectId: HORORA_PRODUCTION_VERCEL_PROJECT_ID,
      })
    ).toMatchObject({ action: "deny", reason: "contradictory_environment" });
    expect(
      resolveHororaNexusLoginTarget({
        hostname: "tagora-time-staging-preview.vercel.app",
        vercelEnv: "preview",
        vercelProjectId: HORORA_PRODUCTION_VERCEL_PROJECT_ID,
      }).action
    ).toBe("deny");
  });

  it("keeps an authenticated app path open and still refuses a legacy login", () => {
    expect(
      resolveHororaRequestAccess({
        pathname: "/admin/utilisateurs",
        hasBrokeredSessionCookie: true,
        ...STAGING_ALIAS,
      })
    ).toEqual({ action: "next" });
    expect(
      resolveHororaRequestAccess({
        pathname: "/employe/login",
        hasBrokeredSessionCookie: true,
        ...STAGING_ALIAS,
      })
    ).toEqual({ action: "redirect", location: NEXUS_STAGING_LOGIN_URL });
    expect(
      resolveHororaRequestAccess({
        pathname: "/api/admin/utilisateurs/directory",
        hasBrokeredSessionCookie: false,
        hostname: "evil.example",
      })
    ).toEqual({ action: "next" });
  });

  it("admits only the dedicated premium preview toward Nexus Staging", () => {
    const decision = resolveHororaNexusLoginTarget(PREMIUM_PREVIEW);
    expect(decision).toEqual({
      action: "redirect",
      environment: "staging",
      location: NEXUS_STAGING_LOGIN_URL,
    });
    expect(NEXUS_STAGING_LOGIN_URL).not.toBe(NEXUS_PUBLIC_LOGIN_URL);
    expect(
      resolveHororaRequestAccess({
        pathname: "/direction",
        hasBrokeredSessionCookie: false,
        ...PREMIUM_PREVIEW,
      })
    ).toEqual({ action: "redirect", location: NEXUS_STAGING_LOGIN_URL });
  });

  it("rejects the premium host when any required proof is missing or production", () => {
    const refusals = [
      { vercelEnv: "production" },
      { vercelEnv: "development" },
      { vercelProjectId: HORORA_PRODUCTION_VERCEL_PROJECT_ID },
      { vercelProjectId: HORORA_STAGING_VERCEL_PROJECT_ID },
      { vercelProjectId: "" },
      { supabaseUrl: HORORA_PRODUCTION_SUPABASE_URL },
      { supabaseUrl: "" },
      { supabaseAnonKey: unsignedJwt(PRODUCTION_REF) },
      { supabaseAnonKey: "" },
      { supabaseServiceRoleKey: unsignedJwt(PRODUCTION_REF) },
      { supabaseServiceRoleKey: "" },
      { nexusIssuer: "https://app.tagora.ca" },
      { nexusIssuer: "" },
      { nexusJwksUrl: "https://app.tagora.ca/.well-known/jwks.json" },
      { nexusJwksUrl: "" },
    ];
    for (const override of refusals) {
      expect(resolveHororaNexusLoginTarget({ ...PREMIUM_PREVIEW, ...override })).toMatchObject({
        action: "deny",
        reason: "contradictory_environment",
      });
    }
    expect(
      resolveHororaNexusLoginTarget({
        hostname: PREMIUM_PREVIEW.hostname,
      })
    ).toMatchObject({ action: "deny", reason: "contradictory_environment" });
  });

  it("does not treat another vercel host as the dedicated premium preview", () => {
    for (const hostname of [
      "tagora-time-premium-preview.vercel.app",
      "tagora-time-premium-preview-4msifh143.vercel.app",
      "tagora-time-premium-preview-4msifh143-other-team.vercel.app",
      "*.vercel.app",
      "tagora-time-j00xn10sc-oliem54s-projects.vercel.app",
    ]) {
      expect(
        resolveHororaNexusLoginTarget({
          ...PREMIUM_PREVIEW,
          hostname,
        }).action
      ).toBe("deny");
    }
    expect(
      resolveHororaNexusLoginTarget({
        ...PREMIUM_PREVIEW,
        hostname: "time.tagora.ca",
        vercelEnv: "production",
        vercelProjectId: HORORA_PRODUCTION_VERCEL_PROJECT_ID,
      })
    ).toEqual({
      action: "redirect",
      environment: "production",
      location: NEXUS_PUBLIC_LOGIN_URL,
    });
  });

  it("admits session mint only for the dedicated premium preview with Staging proofs", () => {
    expect(isDedicatedPremiumPreviewSessionMintAdmitted(PREMIUM_MINT_ENV)).toBe(true);
    expect(isDedicatedPremiumPreviewSessionMintAdmitted({})).toBe(false);
    expect(
      isDedicatedPremiumPreviewSessionMintAdmitted({
        ...PREMIUM_MINT_ENV,
        VERCEL_ENV: "production",
      })
    ).toBe(false);
    expect(
      isDedicatedPremiumPreviewSessionMintAdmitted({
        ...PREMIUM_MINT_ENV,
        VERCEL_PROJECT_ID: HORORA_PRODUCTION_VERCEL_PROJECT_ID,
      })
    ).toBe(false);
    expect(
      isDedicatedPremiumPreviewSessionMintAdmitted({
        ...PREMIUM_MINT_ENV,
        VERCEL_PROJECT_ID: HORORA_STAGING_VERCEL_PROJECT_ID,
        VERCEL_URL: "tagora-time-staging.vercel.app",
      })
    ).toBe(false);
    expect(
      isDedicatedPremiumPreviewSessionMintAdmitted({
        ...PREMIUM_MINT_ENV,
        VERCEL_URL: "time.tagora.ca",
        VERCEL_ENV: "production",
        VERCEL_PROJECT_ID: HORORA_PRODUCTION_VERCEL_PROJECT_ID,
      })
    ).toBe(false);
    expect(
      isDedicatedPremiumPreviewSessionMintAdmitted({
        ...PREMIUM_MINT_ENV,
        NEXT_PUBLIC_SUPABASE_URL: HORORA_PRODUCTION_SUPABASE_URL,
      })
    ).toBe(false);
    expect(
      isDedicatedPremiumPreviewSessionMintAdmitted({
        ...PREMIUM_MINT_ENV,
        NEXUS_HANDOFF_ISSUER: "https://app.tagora.ca",
      })
    ).toBe(false);
    expect(
      isDedicatedPremiumPreviewSessionMintAdmitted({
        ...PREMIUM_MINT_ENV,
        VERCEL_URL: "tagora-time-premium-preview.vercel.app",
      })
    ).toBe(false);
  });

  it("keeps the brokered session cookie host-only", () => {
    const header = serializeBrokeredSessionCookie({
      token: "opaque-session",
      maxAgeSeconds: 60,
      environment: "staging",
    });
    expect(header).toContain("horora_nx_session=");
    expect(header).toContain("HttpOnly");
    expect(header).toContain("Secure");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Path=/");
    expect(cookieHeaderContainsDomain(header)).toBe(false);
  });
});
