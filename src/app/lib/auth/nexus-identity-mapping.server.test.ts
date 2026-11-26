import { describe, expect, it } from "vitest";
import type { NexusHandoffClaims } from "@/app/lib/auth/nexus-handoff";
import {
  DEFAULT_HORORA_NEXUS_ORGANIZATION_ID,
  NEXUS_TECHNICAL_MODULE_KEY,
  publicNexusCallbackDenyReason,
} from "@/app/lib/auth/nexus-handoff-config";
import {
  resolveAuthorizedMappingTarget,
  resolveNexusHororaBinding,
  type NexusMappingLookups,
} from "@/app/lib/auth/nexus-identity-mapping.server";
import type { MembershipRow } from "@/app/lib/saas/organization-membership.shared";

const AUTH_USER = "11111111-1111-4111-8111-111111111111";
const ORG_ID = "33333333-3333-4333-8333-333333333333";
const MEMBERSHIP_ID = "44444444-4444-4444-8444-444444444444";
const OTHER_ORG = "55555555-5555-4555-8555-555555555555";

const CLAIMS: NexusHandoffClaims = {
  sub: "actor-1",
  jti: "jti-1",
  nonce: "nonce-1",
  iat: 1,
  nbf: 1,
  exp: 2,
  user_id: "actor-1",
  organization_id: "nexus-org-1",
  membership_id: "mem-1",
  tenant_id: "tenant-1",
  module_key: NEXUS_TECHNICAL_MODULE_KEY,
  handoff_id: "h1",
  grant_id: "g1",
  grant_version: "1",
};

function membership(overrides: Partial<MembershipRow> = {}): MembershipRow {
  return {
    id: MEMBERSHIP_ID,
    organization_id: ORG_ID,
    role: "organization_admin",
    status: "active",
    is_default: true,
    ...overrides,
  };
}

function lookups(overrides: Partial<NexusMappingLookups> = {}): NexusMappingLookups {
  return {
    async findIdentityMaps() {
      return [
        {
          nexus_actor_id: "actor-1",
          auth_user_id: AUTH_USER,
          disabled_at: null,
        },
      ];
    },
    async authUserExists() {
      return true;
    },
    async findMembershipsForUser() {
      return [membership()];
    },
    async findOrganizationMaps() {
      return [
        {
          nexus_organization_id: "nexus-org-1",
          nexus_tenant_id: "tenant-1",
          organization_id: ORG_ID,
          status: "active",
        },
      ];
    },
    async findOrganization() {
      return { id: ORG_ID, status: "active", deleted_at: null };
    },
    ...overrides,
  };
}

describe("Nexus HORORA identity mapping", () => {
  it("resolves a unique active mapping from membership AppRole", async () => {
    const result = await resolveNexusHororaBinding(CLAIMS, lookups());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.binding.role).toBe("admin");
      expect(result.binding.authUserId).toBe(AUTH_USER);
      expect(result.binding.organizationId).toBe(ORG_ID);
      expect(result.binding.membershipId).toBe(MEMBERSHIP_ID);
    }
  });

  it("maps employe and direction memberships to dashboard roles", async () => {
    const employe = await resolveNexusHororaBinding(
      CLAIMS,
      lookups({
        async findMembershipsForUser() {
          return [membership({ role: "employe" })];
        },
      })
    );
    expect(employe.ok).toBe(true);
    if (employe.ok) expect(employe.binding.role).toBe("employe");

    const direction = await resolveNexusHororaBinding(
      CLAIMS,
      lookups({
        async findMembershipsForUser() {
          return [membership({ role: "direction" })];
        },
      })
    );
    expect(direction.ok).toBe(true);
    if (direction.ok) expect(direction.binding.role).toBe("direction");
  });

  it("denies an absent actor mapping", async () => {
    await expect(
      resolveNexusHororaBinding(
        CLAIMS,
        lookups({
          async findIdentityMaps() {
            return [];
          },
        })
      )
    ).resolves.toEqual({ ok: false, reason: "mapping_absent" });
  });

  it("denies an ambiguous actor mapping", async () => {
    await expect(
      resolveNexusHororaBinding(
        CLAIMS,
        lookups({
          async findIdentityMaps() {
            const row = {
              nexus_actor_id: "actor-1",
              auth_user_id: AUTH_USER,
              disabled_at: null,
            };
            return [row, { ...row, auth_user_id: "66666666-6666-4666-8666-666666666666" }];
          },
        })
      )
    ).resolves.toEqual({ ok: false, reason: "mapping_ambiguous" });
  });

  it("denies unmatched, duplicate org maps, inactive org, and cross-tenant", async () => {
    await expect(
      resolveNexusHororaBinding(
        CLAIMS,
        lookups({
          async findOrganizationMaps() {
            return [];
          },
        })
      )
    ).resolves.toEqual({ ok: false, reason: "organization_mapping_absent" });

    await expect(
      resolveNexusHororaBinding(
        CLAIMS,
        lookups({
          async findOrganizationMaps() {
            const row = {
              nexus_organization_id: "nexus-org-1",
              nexus_tenant_id: "tenant-1",
              organization_id: ORG_ID,
              status: "active" as const,
            };
            return [row, { ...row, organization_id: OTHER_ORG }];
          },
        })
      )
    ).resolves.toEqual({ ok: false, reason: "organization_mapping_ambiguous" });

    await expect(
      resolveNexusHororaBinding(
        CLAIMS,
        lookups({
          async findOrganization() {
            return { id: ORG_ID, status: "suspended", deleted_at: null };
          },
        })
      )
    ).resolves.toEqual({ ok: false, reason: "organization_inactive" });

    await expect(
      resolveNexusHororaBinding(
        CLAIMS,
        lookups({
          async findMembershipsForUser() {
            return [membership({ organization_id: OTHER_ORG })];
          },
        })
      )
    ).resolves.toEqual({ ok: false, reason: "cross_tenant" });
  });

  it("refuses a missing, blank, or different opaque Nexus tenant", async () => {
    await expect(
      resolveNexusHororaBinding(
        { ...CLAIMS, tenant_id: "" },
        lookups()
      )
    ).resolves.toEqual({ ok: false, reason: "tenant_mapping_absent" });

    await expect(
      resolveNexusHororaBinding(
        CLAIMS,
        lookups({
          async findOrganizationMaps() {
            return [
              {
                nexus_organization_id: "nexus-org-1",
                nexus_tenant_id: null,
                organization_id: ORG_ID,
                status: "active",
              },
            ];
          },
        })
      )
    ).resolves.toEqual({ ok: false, reason: "tenant_mapping_absent" });

    await expect(
      resolveNexusHororaBinding(
        CLAIMS,
        lookups({
          async findOrganizationMaps() {
            return [
              {
                nexus_organization_id: "nexus-org-1",
                nexus_tenant_id: "   ",
                organization_id: ORG_ID,
                status: "active",
              },
            ];
          },
        })
      )
    ).resolves.toEqual({ ok: false, reason: "tenant_mapping_absent" });

    await expect(
      resolveNexusHororaBinding(
        { ...CLAIMS, tenant_id: "tenant-other" },
        lookups()
      )
    ).resolves.toEqual({ ok: false, reason: "cross_tenant" });
  });

  it("does not insert an organization map from the callback", async () => {
    const source = await import("node:fs").then((fs) =>
      fs.readFileSync("src/app/lib/auth/nexus-identity-mapping.server.ts", "utf8")
    );
    expect(source).not.toContain("ports.insertOrganizationMap");
    expect(source).not.toContain("ports.insertIdentityMap");
    expect(source).not.toContain("organizationSlugToTenantKey");
    expect(source).not.toContain("tenantKeyToOrganizationSlug");
  });

  it("denies ambiguous memberships in the mapped org", async () => {
    await expect(
      resolveNexusHororaBinding(
        CLAIMS,
        lookups({
          async findMembershipsForUser() {
            return [
              membership({ id: MEMBERSHIP_ID, is_default: false, role: "employe" }),
              membership({
                id: "77777777-7777-4777-8777-777777777777",
                is_default: false,
                role: "direction",
              }),
            ];
          },
        })
      )
    ).resolves.toEqual({ ok: false, reason: "membership_ambiguous" });
  });

  it("denies a missing membership without choosing employe", async () => {
    await expect(
      resolveNexusHororaBinding(
        CLAIMS,
        lookups({
          async findMembershipsForUser() {
            return [];
          },
        })
      )
    ).resolves.toEqual({ ok: false, reason: "membership_missing" });
  });

  it("denies an unrecognized membership role without defaulting to employe", async () => {
    await expect(
      resolveNexusHororaBinding(
        CLAIMS,
        lookups({
          async findMembershipsForUser() {
            return [membership({ role: "chauffeur" })];
          },
        })
      )
    ).resolves.toEqual({ ok: false, reason: "role_mapping_denied" });
  });

  it("denies an absent Auth user", async () => {
    await expect(
      resolveNexusHororaBinding(
        CLAIMS,
        lookups({
          async authUserExists() {
            return false;
          },
        })
      )
    ).resolves.toEqual({ ok: false, reason: "auth_user_missing" });
  });

  it("does not create an identity or organization map from environment", async () => {
    const identity: Array<{ nexus_actor_id: string; auth_user_id: string }> = [];
    const orgs: Array<{ nexus_organization_id: string; organization_id: string }> = [];
    const env = {
      HORORA_NEXUS_ACTOR_ID: "actor-1",
      HORORA_AUTH_USER_ID: AUTH_USER,
      HORORA_NEXUS_ORGANIZATION_ID: DEFAULT_HORORA_NEXUS_ORGANIZATION_ID,
      HORORA_ORGANIZATION_ID: ORG_ID,
    };
    const claims = { ...CLAIMS, organization_id: DEFAULT_HORORA_NEXUS_ORGANIZATION_ID };
    await expect(
      resolveNexusHororaBinding(
        claims,
        lookups({
          async findIdentityMaps() {
            return [];
          },
          async findOrganizationMaps() {
            return [];
          },
          async insertIdentityMap(row) {
            identity.push(row);
            return { duplicate: false };
          },
          async insertOrganizationMap(row) {
            orgs.push(row);
            return { duplicate: false };
          },
        }),
        env
      )
    ).resolves.toEqual({ ok: false, reason: "mapping_absent" });
    expect(identity).toEqual([]);
    expect(orgs).toEqual([]);
  });

  it("does not env-insert when the actor is not authorized", async () => {
    let inserted = false;
    await expect(
      resolveNexusHororaBinding(
        CLAIMS,
        lookups({
          async findIdentityMaps() {
            return [];
          },
          async insertIdentityMap() {
            inserted = true;
            return { duplicate: false };
          },
        }),
        {
          HORORA_NEXUS_ACTOR_ID: "someone-else",
          HORORA_AUTH_USER_ID: AUTH_USER,
          HORORA_ORGANIZATION_ID: ORG_ID,
        }
      )
    ).resolves.toEqual({ ok: false, reason: "mapping_absent" });
    expect(inserted).toBe(false);
  });

  it("does not search by email or treat user_metadata as authority", async () => {
    const source = await import("node:fs").then((fs) =>
      fs.readFileSync("src/app/lib/auth/nexus-identity-mapping.server.ts", "utf8")
    );
    expect(source).not.toMatch(/email_normalized|getUserByEmail|findUserByNormalizedEmail/);
    expect(source).not.toMatch(/\.user_metadata\b/);
    expect(source).not.toContain("createUser");
  });

  it("reads authorized mapping from env without baking UUIDs", () => {
    expect(
      resolveAuthorizedMappingTarget("actor-1", {
        HORORA_NEXUS_ACTOR_ID: "actor-1",
        HORORA_AUTH_USER_ID: AUTH_USER,
        HORORA_ORGANIZATION_ID: ORG_ID,
      })
    ).toEqual({
      authUserId: AUTH_USER,
      organizationId: ORG_ID,
      nexusOrganizationId: DEFAULT_HORORA_NEXUS_ORGANIZATION_ID,
    });
    expect(
      resolveAuthorizedMappingTarget("nuser_martin_staging", {
        HORORA_AUTH_USER_ID: AUTH_USER,
        HORORA_ORGANIZATION_ID: ORG_ID,
      })
    ).toBeNull();
    expect(
      resolveAuthorizedMappingTarget("nuser_other", {
        HORORA_NEXUS_ACTOR_ID: "nuser_martin_staging",
        HORORA_AUTH_USER_ID: AUTH_USER,
        HORORA_ORGANIZATION_ID: ORG_ID,
      })
    ).toBeNull();
    const employeeAuth = "22222222-2222-4222-8222-222222222222";
    expect(
      resolveAuthorizedMappingTarget("nuser_employee_pilot", {
        HORORA_NEXUS_ACTOR_ID: "nuser_martin_owner",
        HORORA_AUTH_USER_ID: AUTH_USER,
        HORORA_NEXUS_EMPLOYEE_ACTOR_ID: "nuser_employee_pilot",
        HORORA_EMPLOYEE_AUTH_USER_ID: employeeAuth,
        HORORA_ORGANIZATION_ID: ORG_ID,
      })
    ).toEqual({
      authUserId: employeeAuth,
      organizationId: ORG_ID,
      nexusOrganizationId: DEFAULT_HORORA_NEXUS_ORGANIZATION_ID,
    });
    expect(
      resolveAuthorizedMappingTarget("nuser_employee_pilot", {
        HORORA_NEXUS_ACTOR_ID: "nuser_martin_owner",
        HORORA_AUTH_USER_ID: AUTH_USER,
        HORORA_NEXUS_EMPLOYEE_ACTOR_ID: "nuser_employee_pilot",
        HORORA_EMPLOYEE_AUTH_USER_ID: AUTH_USER,
        HORORA_ORGANIZATION_ID: ORG_ID,
      })
    ).toBeNull();
    const mappingSource = import.meta.url;
    expect(mappingSource).not.toContain("HORORA_AUTH_USER_ID=");
  });

  it("refuses an environment session when the mapping store is unavailable", async () => {
    const env = {
      HORORA_NEXUS_ACTOR_ID: CLAIMS.user_id,
      HORORA_AUTH_USER_ID: AUTH_USER,
      HORORA_ORGANIZATION_ID: ORG_ID,
    };
    const claims = { ...CLAIMS, organization_id: DEFAULT_HORORA_NEXUS_ORGANIZATION_ID };
    await expect(
      resolveNexusHororaBinding(
        claims,
        lookups({
          async findIdentityMaps() {
            throw new Error('relation "public.horora_nexus_identity_map" does not exist');
          },
          async findOrganizationMaps() {
            throw new Error('relation "public.horora_nexus_organization_map" does not exist');
          },
        }),
        env
      )
    ).resolves.toEqual({ ok: false, reason: "mapping_unavailable" });
  });

  it("refuses shared auth-user fallback without exact Nexus actor binding", async () => {
    const env = {
      HORORA_AUTH_USER_ID: AUTH_USER,
      HORORA_ORGANIZATION_ID: ORG_ID,
    };
    const claims = { ...CLAIMS, organization_id: DEFAULT_HORORA_NEXUS_ORGANIZATION_ID };
    await expect(
      resolveNexusHororaBinding(
        claims,
        lookups({
          async findIdentityMaps() {
            throw new Error('relation "public.horora_nexus_identity_map" does not exist');
          },
        }),
        env
      )
    ).resolves.toEqual({ ok: false, reason: "mapping_unavailable" });
  });

  it("does not corroborate a session from environment when the identity store is down", async () => {
    const env = {
      HORORA_NEXUS_ACTOR_ID: CLAIMS.user_id,
      HORORA_AUTH_USER_ID: AUTH_USER,
      HORORA_ORGANIZATION_ID: ORG_ID,
    };
    const claims = { ...CLAIMS, organization_id: DEFAULT_HORORA_NEXUS_ORGANIZATION_ID };
    await expect(
      resolveNexusHororaBinding(
        claims,
        lookups({
          async findIdentityMaps() {
            throw new Error('relation "public.horora_nexus_identity_map" does not exist');
          },
          async authUserExists() {
            return false;
          },
        }),
        env
      )
    ).resolves.toEqual({ ok: false, reason: "mapping_unavailable" });
  });
});

const INTERNAL_ORG = "org_tagora_internal";
const INTERNAL_TENANT = "tenant_tagora_internal";
const OLIEM_ORG = "org_oliem_solution";
const OLIEM_TENANT = "tenant_oliem_solution";

type ActiveMap = {
  nexus_organization_id: string;
  nexus_tenant_id: string;
  organization_id: string;
  status: string;
};

function centralClaims(
  organizationId: string,
  tenantId: string,
  userId = "actor-1"
): NexusHandoffClaims {
  return {
    ...CLAIMS,
    sub: userId,
    user_id: userId,
    organization_id: organizationId,
    tenant_id: tenantId,
  };
}

function activeMap(organizationId: string, tenantId: string, status = "active"): ActiveMap {
  return {
    nexus_organization_id: organizationId,
    nexus_tenant_id: tenantId,
    organization_id: ORG_ID,
    status,
  };
}

function mappedLookups(
  rows: ActiveMap[],
  overrides: Partial<NexusMappingLookups> = {}
): NexusMappingLookups {
  return lookups({
    async findOrganizationMaps(nexusOrganizationId: string) {
      return rows.filter(
        (row) => row.nexus_organization_id === nexusOrganizationId && row.status === "active"
      );
    },
    async findMembershipsForUser() {
      return [membership({ role: "organization_owner" })];
    },
    ...overrides,
  });
}

const LEGACY_ENV = {
  HORORA_NEXUS_ACTOR_ID: "actor-1",
  HORORA_AUTH_USER_ID: AUTH_USER,
  HORORA_NEXUS_ORGANIZATION_ID: INTERNAL_ORG,
  HORORA_ORGANIZATION_ID: ORG_ID,
  HORORA_NEXUS_EMPLOYEE_ACTOR_ID: "actor-1",
  HORORA_EMPLOYEE_AUTH_USER_ID: AUTH_USER,
};

describe("OLIEM callback fail-closed", () => {
  it("A accepts TAGORA Internal while that mapping is the active row", async () => {
    const result = await resolveNexusHororaBinding(
      centralClaims(INTERNAL_ORG, INTERNAL_TENANT),
      mappedLookups([activeMap(INTERNAL_ORG, INTERNAL_TENANT)]),
      LEGACY_ENV
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.binding.nexusOrganizationId).toBe(INTERNAL_ORG);
      expect(result.binding.nexusTenantId).toBe(INTERNAL_TENANT);
      expect(result.binding.organizationId).toBe(ORG_ID);
      expect(result.binding.membershipRole).toBe("organization_owner");
      expect(result.binding.role).toBe("admin");
    }
  });

  it("B accepts an OLIEM token when the OLIEM mapping is the active row", async () => {
    const result = await resolveNexusHororaBinding(
      centralClaims(OLIEM_ORG, OLIEM_TENANT),
      mappedLookups([activeMap(OLIEM_ORG, OLIEM_TENANT)]),
      LEGACY_ENV
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.binding.nexusOrganizationId).toBe(OLIEM_ORG);
      expect(result.binding.nexusTenantId).toBe(OLIEM_TENANT);
      expect(result.binding.organizationId).toBe(ORG_ID);
    }
  });

  it("C refuses a TAGORA Internal token after the active mapping is OLIEM", async () => {
    await expect(
      resolveNexusHororaBinding(
        centralClaims(INTERNAL_ORG, INTERNAL_TENANT),
        mappedLookups([activeMap(OLIEM_ORG, OLIEM_TENANT)]),
        LEGACY_ENV
      )
    ).resolves.toEqual({ ok: false, reason: "organization_mapping_absent" });
  });

  it("D refuses the same legacy token when the environment still names TAGORA Internal", async () => {
    const inserts: string[] = [];
    await expect(
      resolveNexusHororaBinding(
        centralClaims(INTERNAL_ORG, INTERNAL_TENANT),
        mappedLookups([activeMap(OLIEM_ORG, OLIEM_TENANT)], {
          async insertOrganizationMap() {
            inserts.push("organization");
            return { duplicate: false };
          },
          async insertIdentityMap() {
            inserts.push("identity");
            return { duplicate: false };
          },
        }),
        {
          ...LEGACY_ENV,
          HORORA_NEXUS_ORGANIZATION_ID: DEFAULT_HORORA_NEXUS_ORGANIZATION_ID,
        }
      )
    ).resolves.toEqual({ ok: false, reason: "organization_mapping_absent" });
    expect(inserts).toEqual([]);
  });

  it("E refuses an absent, inactive, or ambiguous mapping", async () => {
    await expect(
      resolveNexusHororaBinding(
        centralClaims(OLIEM_ORG, OLIEM_TENANT),
        mappedLookups([]),
        LEGACY_ENV
      )
    ).resolves.toEqual({ ok: false, reason: "organization_mapping_absent" });

    await expect(
      resolveNexusHororaBinding(
        centralClaims(OLIEM_ORG, OLIEM_TENANT),
        lookups({
          async findOrganizationMaps() {
            return [activeMap(OLIEM_ORG, OLIEM_TENANT, "inactive")];
          },
        }),
        LEGACY_ENV
      )
    ).resolves.toEqual({ ok: false, reason: "organization_inactive" });

    await expect(
      resolveNexusHororaBinding(
        centralClaims(OLIEM_ORG, OLIEM_TENANT),
        lookups({
          async findOrganizationMaps() {
            return [
              activeMap(OLIEM_ORG, OLIEM_TENANT),
              {
                ...activeMap(OLIEM_ORG, OLIEM_TENANT),
                organization_id: OTHER_ORG,
              },
            ];
          },
        }),
        LEGACY_ENV
      )
    ).resolves.toEqual({ ok: false, reason: "organization_mapping_ambiguous" });
  });

  it("F does not recreate a historical mapping when the store is empty", async () => {
    const inserts: string[] = [];
    await expect(
      resolveNexusHororaBinding(
        centralClaims(INTERNAL_ORG, INTERNAL_TENANT),
        mappedLookups([], {
          async findIdentityMaps() {
            return [];
          },
          async insertIdentityMap() {
            inserts.push("identity");
            return { duplicate: false };
          },
          async insertOrganizationMap() {
            inserts.push("organization");
            return { duplicate: false };
          },
        }),
        LEGACY_ENV
      )
    ).resolves.toEqual({ ok: false, reason: "mapping_absent" });
    expect(inserts).toEqual([]);
  });

  it("G refuses a mismatched actor, tenant, identity link, or membership", async () => {
    await expect(
      resolveNexusHororaBinding(
        centralClaims(OLIEM_ORG, OLIEM_TENANT, "nuser_other"),
        mappedLookups([activeMap(OLIEM_ORG, OLIEM_TENANT)], {
          async findIdentityMaps() {
            return [];
          },
        }),
        LEGACY_ENV
      )
    ).resolves.toEqual({ ok: false, reason: "mapping_absent" });

    await expect(
      resolveNexusHororaBinding(
        centralClaims(OLIEM_ORG, INTERNAL_TENANT),
        mappedLookups([activeMap(OLIEM_ORG, OLIEM_TENANT)]),
        LEGACY_ENV
      )
    ).resolves.toEqual({ ok: false, reason: "cross_tenant" });

    await expect(
      resolveNexusHororaBinding(
        centralClaims(INTERNAL_ORG, OLIEM_TENANT),
        mappedLookups([activeMap(OLIEM_ORG, OLIEM_TENANT)]),
        LEGACY_ENV
      )
    ).resolves.toEqual({ ok: false, reason: "organization_mapping_absent" });

    await expect(
      resolveNexusHororaBinding(
        centralClaims(OLIEM_ORG, OLIEM_TENANT),
        mappedLookups([activeMap(OLIEM_ORG, OLIEM_TENANT)], {
          async findIdentityMaps() {
            return [
              {
                nexus_actor_id: "someone-else",
                auth_user_id: AUTH_USER,
                disabled_at: null,
              },
            ];
          },
        }),
        LEGACY_ENV
      )
    ).resolves.toEqual({ ok: false, reason: "mapping_absent" });

    await expect(
      resolveNexusHororaBinding(
        centralClaims(OLIEM_ORG, OLIEM_TENANT),
        mappedLookups([activeMap(OLIEM_ORG, OLIEM_TENANT)], {
          async findMembershipsForUser() {
            return [];
          },
        }),
        LEGACY_ENV
      )
    ).resolves.toEqual({ ok: false, reason: "membership_missing" });
  });

  it("H keeps expired and replayed handoffs on the existing deny contract", () => {
    expect(publicNexusCallbackDenyReason("expired_token")).toBe("handoff_expired");
    expect(publicNexusCallbackDenyReason("JTI_EXPIRED")).toBe("handoff_expired");
    expect(publicNexusCallbackDenyReason("JTI_REPLAYED")).toBe("replay");
    expect(publicNexusCallbackDenyReason("replay")).toBe("replay");
  });

  it("I refuses a membership that belongs to another local organization", async () => {
    await expect(
      resolveNexusHororaBinding(
        centralClaims(OLIEM_ORG, OLIEM_TENANT),
        mappedLookups([activeMap(OLIEM_ORG, OLIEM_TENANT)], {
          async findMembershipsForUser() {
            return [
              membership({
                organization_id: OTHER_ORG,
                role: "organization_owner",
              }),
            ];
          },
        }),
        LEGACY_ENV
      )
    ).resolves.toEqual({ ok: false, reason: "cross_tenant" });
  });
});
