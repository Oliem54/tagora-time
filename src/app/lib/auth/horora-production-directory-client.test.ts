import { readFileSync } from "node:fs";
import { join } from "node:path";
import { exportJWK, generateKeyPair } from "jose";
import { describe, expect, it, vi } from "vitest";
import {
  HORORA_PRODUCTION_VERCEL_PROJECT_ID,
  HORORA_STAGING_VERCEL_PROJECT_ID,
} from "@/app/lib/canonical-domains";
import {
  HORORA_DIRECTORY_ASSERTION_TTL_SECONDS,
  HORORA_DIRECTORY_AUDIENCE,
  HORORA_DIRECTORY_CLIENT_ID,
  HORORA_DIRECTORY_PRODUCTION_PRIVATE_JWK_ENV,
  HORORA_DIRECTORY_STAGING_PRIVATE_JWK_ENV,
  HORORA_PRODUCTION_DIRECTORY_KEY_ID,
} from "@/app/lib/auth/horora-authorized-module-directory-client.shared";

vi.mock("server-only", () => ({}));

const scope = {
  tenantId: "tenant_tagora_internal",
  organizationId: "org_tagora_internal",
  moduleKey: "tagora_time" as const,
};

const employeeId = "nuser_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

async function productionJwk(kid: string = HORORA_PRODUCTION_DIRECTORY_KEY_ID) {
  const { privateKey } = await generateKeyPair("ES256", { extractable: true });
  const jwk = await exportJWK(privateKey);
  jwk.kid = kid;
  jwk.alg = "ES256";
  return jwk;
}

function productionEnv(jwk?: unknown, extra: Record<string, string> = {}) {
  return {
    VERCEL_PROJECT_ID: HORORA_PRODUCTION_VERCEL_PROJECT_ID,
    VERCEL_ENV: "production",
    ...(jwk ? { [HORORA_DIRECTORY_PRODUCTION_PRIVATE_JWK_ENV]: JSON.stringify(jwk) } : {}),
    ...extra,
  };
}

function directoryBody(entries: unknown[]) {
  return {
    ok: true,
    contract: "AUTHORIZED_MODULE_DIRECTORY_V1",
    contractVersion: "1",
    businessPermissionsAuthority: false,
    defaultBusinessAccess: "DENY",
    identityMatch: "EXPLICIT_NUSER_MAPPING_ONLY",
    emailMatch: "FORBIDDEN",
    complete: true,
    reasonCode: "DIRECTORY_READY",
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    moduleKey: "tagora_time",
    entries,
  };
}

function entry(overrides: Record<string, unknown> = {}) {
  return {
    userId: employeeId,
    displayName: "Employé QA",
    contactEmail: "info@pi-titan.com",
    technicalKey: "tagora_time",
    status: "ACTIVE",
    organizationId: scope.organizationId,
    tenantId: scope.tenantId,
    nexusRoleKey: "employe",
    accessVersion: 1,
    defaultBusinessAccess: "DENY",
    businessPermissions: null,
    ...overrides,
  };
}

function claimsOf(token: string) {
  const [header, payload] = token.replace(/^Bearer /, "").split(".");
  return {
    header: JSON.parse(Buffer.from(header, "base64url").toString("utf8")) as {
      alg: string;
      kid: string;
      typ: string;
    },
    payload: JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      iss: string;
      sub: string;
      aud: string;
      tenant_id: string;
      organization_id: string;
      module_key: string;
      exp: number;
      iat: number;
      jti: string;
    },
  };
}

describe("HORORA production directory client", () => {
  it("keeps the private production JWK on the server module", () => {
    const root = process.cwd();
    const shared = readFileSync(
      join(root, "src/app/lib/auth/horora-authorized-module-directory-client.shared.ts"),
      "utf8"
    );
    const assertion = readFileSync(
      join(root, "src/app/lib/auth/horora-directory-service-assertion.shared.ts"),
      "utf8"
    );
    const server = readFileSync(
      join(root, "src/app/lib/auth/horora-directory-nexus.server.ts"),
      "utf8"
    );
    expect(shared).toContain(HORORA_DIRECTORY_PRODUCTION_PRIVATE_JWK_ENV);
    expect(shared).not.toContain("JSON.parse");
    expect(shared).not.toContain("process.env");
    expect(assertion).not.toContain(HORORA_DIRECTORY_PRODUCTION_PRIVATE_JWK_ENV);
    expect(server).toContain("env[HORORA_DIRECTORY_PRODUCTION_PRIVATE_JWK_ENV]");
    expect(server).not.toContain("NEXUS_DIRECTORY_HORORA_PRODUCTION_PUBLIC_JWK");
  });

  it("does not call Nexus when the production key is absent or is a staging key", async () => {
    const stagingKey = await productionJwk("horora-staging-directory-es256-2026-11-12");
    const { fetchHororaProductionDirectory, readLiveAuthorizedModuleDirectory } = await import(
      "@/app/lib/auth/horora-directory-nexus.server"
    );
    const fetchImpl = vi.fn();
    const missing = await fetchHororaProductionDirectory({
      query: scope,
      env: productionEnv(),
      fetchImpl,
    });
    const stagingKid = await fetchHororaProductionDirectory({
      query: scope,
      env: productionEnv(stagingKey),
      fetchImpl,
    });
    const stagingEnvOnly = await fetchHororaProductionDirectory({
      query: scope,
      env: productionEnv(undefined, {
        [HORORA_DIRECTORY_STAGING_PRIVATE_JWK_ENV]: JSON.stringify(await productionJwk()),
      }),
      fetchImpl,
    });
    const held = await readLiveAuthorizedModuleDirectory({
      query: scope,
      env: productionEnv(),
      fetchImpl,
    });
    expect(missing.reasonCode).toBe("DIRECTORY_KEY_UNAVAILABLE");
    expect(stagingKid.reasonCode).toBe("DIRECTORY_KEY_UNAVAILABLE");
    expect(stagingEnvOnly.reasonCode).toBe("DIRECTORY_KEY_UNAVAILABLE");
    expect(held).toMatchObject({ ok: false, status: "service_uncertified", directory: null });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects staging origins, the staging project, and a foreign organization before the network", async () => {
    const jwk = await productionJwk();
    const { fetchHororaProductionDirectory } = await import(
      "@/app/lib/auth/horora-directory-nexus.server"
    );
    const fetchImpl = vi.fn();
    const stagingOrigin = await fetchHororaProductionDirectory({
      query: scope,
      env: productionEnv(jwk, { HORORA_DIRECTORY_NEXUS_ORIGIN: "https://app.staging.tagora.ca" }),
      fetchImpl,
    });
    const previewOrigin = await fetchHororaProductionDirectory({
      query: scope,
      env: productionEnv(jwk, {
        HORORA_DIRECTORY_NEXUS_ORIGIN:
          "https://tagora-nexus-staging-1m52r47y5-oliem54s-projects.vercel.app",
      }),
      fetchImpl,
    });
    const stagingProject = await fetchHororaProductionDirectory({
      query: scope,
      env: {
        ...productionEnv(jwk),
        VERCEL_PROJECT_ID: HORORA_STAGING_VERCEL_PROJECT_ID,
        VERCEL_ENV: "preview",
      },
      fetchImpl,
    });
    const foreign = await fetchHororaProductionDirectory({
      query: { ...scope, organizationId: "org_other", tenantId: "tenant_other" },
      env: productionEnv(jwk),
      fetchImpl,
    });
    expect(stagingOrigin.reasonCode).toBe("ORIGIN_REJECTED");
    expect(previewOrigin.reasonCode).toBe("ORIGIN_REJECTED");
    expect(stagingProject.reasonCode).toBe("RUNTIME_FORBIDDEN");
    expect(foreign).toMatchObject({ classification: "query_rejected", reasonCode: "FILTER_REQUIRED" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("calls only the exact isolated Nexus deployment when validation is authorized", async () => {
    const jwk = await productionJwk();
    const {
      fetchHororaProductionDirectory,
      HORORA_ISOLATED_VALIDATION_ENV,
      HORORA_ISOLATED_VALIDATION_VALUE,
      NEXUS_ISOLATED_VALIDATION_DIRECTORY_ORIGIN,
    } = await import("@/app/lib/auth/horora-directory-nexus.server");
    const fetchImpl = vi.fn(async () => Response.json(directoryBody([entry()])));
    const isolated = await fetchHororaProductionDirectory({
      query: scope,
      env: productionEnv(jwk, {
        [HORORA_ISOLATED_VALIDATION_ENV]: HORORA_ISOLATED_VALIDATION_VALUE,
        HORORA_DIRECTORY_NEXUS_ORIGIN: "https://evil.example",
        VERCEL_AUTOMATION_BYPASS_SECRET: "bypass-not-a-key",
      }),
      fetchImpl,
    });
    const inexact = await fetchHororaProductionDirectory({
      query: scope,
      env: productionEnv(jwk, {
        [HORORA_ISOLATED_VALIDATION_ENV]: NEXUS_ISOLATED_VALIDATION_DIRECTORY_ORIGIN,
      }),
      fetchImpl,
    });
    const stagingFlag = await fetchHororaProductionDirectory({
      query: scope,
      env: {
        ...productionEnv(jwk, {
          [HORORA_ISOLATED_VALIDATION_ENV]: HORORA_ISOLATED_VALIDATION_VALUE,
        }),
        VERCEL_PROJECT_ID: HORORA_STAGING_VERCEL_PROJECT_ID,
        VERCEL_ENV: "preview",
      },
      fetchImpl,
    });
    expect(isolated.ok).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.origin).toBe(NEXUS_ISOLATED_VALIDATION_DIRECTORY_ORIGIN);
    expect(url.hostname).toBe("tagora-nexus-isolated-validation.vercel.app");
    expect(url.hostname).not.toBe("app.tagora.ca");
    expect(url.hostname).not.toBe("tagora-nexus.vercel.app");
    expect(String(url)).not.toContain("e2twgeppn");
    expect(String(url)).not.toContain("evil.example");
    expect(String(url)).not.toContain("app.staging.tagora.ca");
    const headers = new Headers(init.headers);
    expect(headers.get("x-vercel-protection-bypass")).toBe("bypass-not-a-key");
    expect(headers.get("authorization")).not.toContain("bypass-not-a-key");
    expect(inexact.ok).toBe(true);
    expect(String((fetchImpl.mock.calls[1] as unknown as [URL])[0])).toContain(
      "https://app.tagora.ca/"
    );
    expect(stagingFlag.reasonCode).toBe("RUNTIME_FORBIDDEN");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("signs the official production contract and drops non-canonical rows", async () => {
    const jwk = await productionJwk();
    const { fetchHororaProductionDirectory } = await import(
      "@/app/lib/auth/horora-directory-nexus.server"
    );
    const fetchImpl = vi.fn(async () =>
      Response.json(
        directoryBody([
          entry(),
          entry({ userId: "nuser_not_canonical" }),
          entry({
            userId: "nuser_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            organizationId: "org_other",
          }),
          entry({ userId: "nuser_cccccccccccccccccccccccccccccccc", businessPermissions: ["owner"] }),
        ])
      )
    );
    const now = new Date("2026-11-23T15:00:00.000Z");
    const first = await fetchHororaProductionDirectory({
      query: scope,
      env: productionEnv(jwk),
      fetchImpl,
      now,
    });
    const second = await fetchHororaProductionDirectory({
      query: scope,
      env: productionEnv(jwk),
      fetchImpl,
      now,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.entries.map((row) => row.userId)).toEqual([employeeId]);
    expect(first.defaultBusinessAccess).toBe("DENY");
    expect(first.businessPermissionsAuthority).toBe(false);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe(
      "https://app.tagora.ca/api/nexus/service/authorized-module-directory?tenantId=tenant_tagora_internal&organizationId=org_tagora_internal&moduleKey=tagora_time"
    );
    const header = new Headers(init.headers).get("authorization") ?? "";
    const firstClaims = claimsOf(header);
    const secondHeader = new Headers(
      (fetchImpl.mock.calls[1] as unknown as [URL, RequestInit])[1].headers
    ).get("authorization") ?? "";
    const secondClaims = claimsOf(secondHeader);
    expect(firstClaims.header).toMatchObject({
      alg: "ES256",
      kid: HORORA_PRODUCTION_DIRECTORY_KEY_ID,
      typ: "JWT",
    });
    expect(firstClaims.payload.iss).toBe(HORORA_DIRECTORY_CLIENT_ID);
    expect(firstClaims.payload.sub).toBe(HORORA_DIRECTORY_CLIENT_ID);
    expect(firstClaims.payload.aud).toBe(HORORA_DIRECTORY_AUDIENCE);
    expect(firstClaims.payload.tenant_id).toBe(scope.tenantId);
    expect(firstClaims.payload.organization_id).toBe(scope.organizationId);
    expect(firstClaims.payload.module_key).toBe("tagora_time");
    expect(firstClaims.payload.exp - firstClaims.payload.iat).toBe(HORORA_DIRECTORY_ASSERTION_TTL_SECONDS);
    expect(firstClaims.payload.jti).toMatch(/^[0-9a-f-]{36}$/);
    expect(secondClaims.payload.jti).not.toBe(firstClaims.payload.jti);
    expect(header).not.toContain(String(jwk.d));
    expect(second.ok).toBe(true);
  });

  it("selects only the production directory for the live read and session check", async () => {
    const jwk = await productionJwk();
    const {
      clearHororaDirectoryCacheForTests,
      fetchHororaStagingDirectory,
      inspectLiveDirectorySession,
      readLiveAuthorizedModuleDirectory,
    } = await import("@/app/lib/auth/horora-directory-nexus.server");
    clearHororaDirectoryCacheForTests();
    const fetchImpl = vi.fn(async () =>
      Response.json(directoryBody([entry({ status: "REVOKED" })]))
    );
    const read = await readLiveAuthorizedModuleDirectory({
      query: scope,
      env: productionEnv(jwk),
      fetchImpl,
    });
    const session = await inspectLiveDirectorySession({
      nexusActorId: employeeId,
      hororaOrganizationId: "org-horora",
      nexusOrganizationId: scope.organizationId,
      env: productionEnv(jwk),
      fetchImpl,
      scope,
      now: new Date(Date.now() + 60_000),
    });
    const held = await inspectLiveDirectorySession({
      nexusActorId: employeeId,
      hororaOrganizationId: "org-horora",
      nexusOrganizationId: scope.organizationId,
      env: productionEnv(),
      fetchImpl,
      scope,
    });
    const loose = await inspectLiveDirectorySession({
      nexusActorId: "nuser_not_canonical",
      hororaOrganizationId: "org-horora",
      nexusOrganizationId: scope.organizationId,
      env: productionEnv(jwk),
      fetchImpl,
      scope,
    });
    const foreign = await inspectLiveDirectorySession({
      nexusActorId: employeeId,
      hororaOrganizationId: "org-horora",
      nexusOrganizationId: "org_other",
      env: productionEnv(jwk),
      fetchImpl,
      scope: { ...scope, organizationId: "org_other", tenantId: "tenant_other" },
    });
    const stagingBlocked = await fetchHororaStagingDirectory({
      query: scope,
      env: productionEnv(jwk),
      fetchImpl,
      allowOutsideVercel: true,
    });
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.directory.entries.map((row) => row.userId)).toEqual([employeeId]);
    expect(session).toEqual({ action: "revoke", observation: "revoked" });
    expect(held).toEqual({ action: "keep", observation: "held" });
    expect(loose).toEqual({ action: "keep", observation: "absent" });
    expect(foreign).toEqual({ action: "keep", observation: "unavailable" });
    expect(stagingBlocked.reasonCode).toBe("RUNTIME_FORBIDDEN");
    const urls = fetchImpl.mock.calls.map((call) => String((call as unknown as [URL])[0]));
    expect(urls.length).toBe(2);
    expect(urls.every((url) => url.startsWith("https://app.tagora.ca/api/nexus/service/authorized-module-directory"))).toBe(true);
    expect(urls.some((url) => url.includes("staging"))).toBe(false);
  });
});
