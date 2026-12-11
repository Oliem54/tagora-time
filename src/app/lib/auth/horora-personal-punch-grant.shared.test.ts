import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { hororaPortalRoleAllows } from "@/app/lib/auth/horora-role-model.shared";
import {
  evaluateHororaPersonalPunchGrant,
  isHororaPersonalPunchGrantTableAbsent,
  type HororaPersonalPunchEmployeeScope,
  type HororaPersonalPunchGrantRecord,
} from "@/app/lib/auth/horora-personal-punch-grant.shared";

const root = process.cwd();
const authUserId = "11111111-1111-4111-8111-111111111111";
const otherUserId = "22222222-2222-4222-8222-222222222222";
const organizationId = "33333333-3333-4333-8333-333333333333";
const otherOrganizationId = "44444444-4444-4444-8444-444444444444";
const companyId = "55555555-5555-4555-8555-555555555555";
const otherCompanyId = "66666666-6666-4666-8666-666666666666";
const nowIso = "2026-12-06T12:00:00.000Z";

function employee(
  overrides: Partial<HororaPersonalPunchEmployeeScope> = {}
): HororaPersonalPunchEmployeeScope {
  return {
    authUserId,
    organizationId,
    organizationCompanyId: companyId,
    primaryCompany: "titan_produits_industriels",
    active: true,
    ...overrides,
  };
}

function grant(
  overrides: Partial<HororaPersonalPunchGrantRecord> = {}
): HororaPersonalPunchGrantRecord {
  return {
    authUserId,
    organizationId,
    organizationCompanyId: companyId,
    companyCode: "titan_produits_industriels",
    capabilities: ["punch_in_out", "punch_break_meal"],
    status: "active",
    expiresAt: null,
    revokedAt: null,
    ...overrides,
  };
}

function read(path: string) {
  return readFileSync(join(root, path), "utf8");
}

describe("nominative direction personal punch grant", () => {
  it("allows a direction user when the Titan grant is active", () => {
    const decision = evaluateHororaPersonalPunchGrant({
      portalRole: "direction",
      capability: "punch_in_out",
      callerAuthUserId: authUserId,
      sessionOrganizationId: organizationId,
      employee: employee(),
      grants: [grant()],
      nowIso,
    });
    expect(decision).toEqual({ allowed: true, reason: "grant_active" });
  });

  it("keeps approve_anomalies on the direction role", () => {
    expect(hororaPortalRoleAllows("direction", "approve_anomalies")).toBe(true);
    expect(hororaPortalRoleAllows("direction", "punch_in_out")).toBe(false);
    const approve = read(
      "src/app/api/direction/horodateur/exceptions/[id]/approve/route.ts"
    );
    expect(approve).toContain(
      'requireDirectionHorodateurAccess(req, "approve_anomalies"'
    );
  });

  it("refuses another direction user without a grant", () => {
    expect(
      evaluateHororaPersonalPunchGrant({
        portalRole: "direction",
        capability: "punch_in_out",
        callerAuthUserId: otherUserId,
        sessionOrganizationId: organizationId,
        employee: employee({ authUserId: otherUserId }),
        grants: [],
        nowIso,
      })
    ).toEqual({ allowed: false, reason: "grant_absent" });
  });

  it("allows an administrator only when the personal punch grant is active", () => {
    expect(hororaPortalRoleAllows("admin", "punch_in_out")).toBe(false);
    expect(
      evaluateHororaPersonalPunchGrant({
        portalRole: "admin",
        capability: "punch_in_out",
        callerAuthUserId: authUserId,
        sessionOrganizationId: organizationId,
        employee: employee(),
        grants: [grant()],
        nowIso,
      })
    ).toEqual({ allowed: true, reason: "grant_active" });
    expect(
      evaluateHororaPersonalPunchGrant({
        portalRole: "admin",
        capability: "view_own_hours",
        callerAuthUserId: authUserId,
        sessionOrganizationId: organizationId,
        employee: employee(),
        grants: [],
        nowIso,
      })
    ).toEqual({ allowed: false, reason: "grant_absent" });
  });

  it("leaves the regular employee punch role unchanged", () => {
    expect(hororaPortalRoleAllows("employe", "punch_in_out")).toBe(true);
    expect(hororaPortalRoleAllows("employe", "punch_break_meal")).toBe(true);
    expect(
      evaluateHororaPersonalPunchGrant({
        portalRole: "employe",
        capability: "punch_in_out",
        callerAuthUserId: authUserId,
        sessionOrganizationId: organizationId,
        employee: employee(),
        grants: [grant()],
        nowIso,
      })
    ).toEqual({ allowed: false, reason: "role_not_direction" });
  });

  it("refuses a grant for another organization or another company", () => {
    expect(
      evaluateHororaPersonalPunchGrant({
        portalRole: "direction",
        capability: "punch_in_out",
        callerAuthUserId: authUserId,
        sessionOrganizationId: otherOrganizationId,
        employee: employee(),
        grants: [grant()],
        nowIso,
      }).reason
    ).toBe("organization_mismatch");
    expect(
      evaluateHororaPersonalPunchGrant({
        portalRole: "direction",
        capability: "punch_in_out",
        callerAuthUserId: authUserId,
        sessionOrganizationId: organizationId,
        employee: employee(),
        grants: [grant({ organizationId: otherOrganizationId })],
        nowIso,
      }).reason
    ).toBe("grant_absent");
    expect(
      evaluateHororaPersonalPunchGrant({
        portalRole: "direction",
        capability: "punch_in_out",
        callerAuthUserId: authUserId,
        sessionOrganizationId: organizationId,
        employee: employee(),
        grants: [grant({ companyCode: "oliem_solutions" })],
        nowIso,
      }).reason
    ).toBe("grant_absent");
    expect(
      evaluateHororaPersonalPunchGrant({
        portalRole: "direction",
        capability: "punch_in_out",
        callerAuthUserId: authUserId,
        sessionOrganizationId: organizationId,
        employee: employee({ organizationCompanyId: otherCompanyId }),
        grants: [grant()],
        nowIso,
      }).reason
    ).toBe("grant_absent");
  });

  it("refuses an absent, expired or revoked grant", () => {
    expect(
      evaluateHororaPersonalPunchGrant({
        portalRole: "direction",
        capability: "punch_in_out",
        callerAuthUserId: authUserId,
        sessionOrganizationId: organizationId,
        employee: employee(),
        grants: [],
        nowIso,
      }).reason
    ).toBe("grant_absent");
    expect(
      evaluateHororaPersonalPunchGrant({
        portalRole: "direction",
        capability: "punch_in_out",
        callerAuthUserId: authUserId,
        sessionOrganizationId: organizationId,
        employee: employee(),
        grants: [grant({ expiresAt: "2026-12-06T11:59:00.000Z" })],
        nowIso,
      }).reason
    ).toBe("grant_expired");
    expect(
      evaluateHororaPersonalPunchGrant({
        portalRole: "direction",
        capability: "punch_in_out",
        callerAuthUserId: authUserId,
        sessionOrganizationId: organizationId,
        employee: employee(),
        grants: [grant({ status: "revoked", revokedAt: nowIso })],
        nowIso,
      }).reason
    ).toBe("grant_revoked");
    expect(
      evaluateHororaPersonalPunchGrant({
        portalRole: "direction",
        capability: "punch_in_out",
        callerAuthUserId: authUserId,
        sessionOrganizationId: organizationId,
        employee: employee(),
        grants: [],
        lookupFailed: "table_absent",
        nowIso,
      }).reason
    ).toBe("table_absent");
  });

  it("does not turn a grant without a fiche or membership into punch access", () => {
    expect(
      evaluateHororaPersonalPunchGrant({
        portalRole: "direction",
        capability: "punch_in_out",
        callerAuthUserId: authUserId,
        sessionOrganizationId: organizationId,
        employee: employee({ active: false }),
        grants: [grant()],
        nowIso,
      }).allowed
    ).toBe(false);
    const shared = read("src/app/api/horodateur/_shared.ts");
    const profileAt = shared.indexOf("evaluateResolvedEmployeePunchProfile({");
    const grantAt = shared.indexOf("lookupHororaPersonalPunchGrants(user.id)");
    expect(profileAt).toBeGreaterThan(-1);
    expect(grantAt).toBeGreaterThan(profileAt);
    expect(shared).toContain("Aucune fiche employe n est liee");
  });

  it("keeps the server punch, GPS and duplicate controls in place", () => {
    const shared = read("src/app/api/horodateur/_shared.ts");
    const decision = read("src/app/api/horodateur/employee-access-decision.shared.ts");
    const punch = read("src/app/api/horodateur/punch/route.ts");
    const service = read("src/app/lib/horodateur-v1/service.ts");
    const server = read("src/app/lib/auth/horora-personal-punch-grant.server.ts");
    const migration = read(
      "supabase/migrations/20261206190000_horora_personal_punch_grants.sql"
    );

    expect(shared).toContain("decideEmployeeHorodateurAccess");
    expect(decision).toContain('role !== "employe"');
    expect(shared).toContain('hasUserPermission(user, "terrain", role)');
    expect(shared).toContain("lookupHororaPersonalPunchGrants(user.id)");
    expect(shared).toContain("evaluateHororaPersonalPunchGrant");
    expect(shared).not.toContain("createAdminSupabaseClient");
    expect(server).toContain('.eq("auth_user_id", authUserId)');
    expect(server).not.toContain(".insert(");
    expect(server).not.toContain(".update(");
    expect(server).not.toContain(".delete(");
    expect(punch).toContain("evaluateEmployeeWebPunchGps");
    expect(punch).toContain("GPS_OUT_OF_ZONE");
    expect(service).toContain("isDuplicatePunchWithinWindow");
    expect(migration).toContain("horora_personal_punch_grants");
    expect(migration).toContain("Do not apply this file");
    expect(shared).not.toContain("Cloutier");
    expect(server).not.toContain("Cloutier");
    expect(isHororaPersonalPunchGrantTableAbsent({ code: "42P01" })).toBe(true);
  });
});
