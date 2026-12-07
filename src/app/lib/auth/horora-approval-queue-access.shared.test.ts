import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hororaPortalRoleAllows } from "@/app/lib/auth/horora-role-model.shared";
import { evaluateHororaPersonalPunchGrant } from "@/app/lib/auth/horora-personal-punch-grant.shared";
import { evaluateHororaApprovalQueueAccess } from "@/app/lib/auth/horora-approval-queue-access.shared";

const root = process.cwd();
const organizationId = "33333333-3333-4333-8333-333333333333";
const otherOrganizationId = "44444444-4444-4444-8444-444444444444";
const companyId = "55555555-5555-4555-8555-555555555555";
const otherCompanyId = "66666666-6666-4666-8666-666666666666";
const authUserId = "11111111-1111-4111-8111-111111111111";
const nowIso = "2026-12-06T12:00:00.000Z";

function read(rel: string) {
  return readFileSync(join(root, rel), "utf8");
}

describe("direction approval queue access", () => {
  it("allows direction when approve_anomalies is already effective and terrain is absent", () => {
    expect(hororaPortalRoleAllows("direction", "approve_anomalies")).toBe(true);
    expect(
      evaluateHororaApprovalQueueAccess({
        portalRole: "direction",
        capability: "approve_anomalies",
        membershipStatus: "active",
        scopedAllowed: true,
        terrainPermission: false,
        sessionOrganizationId: organizationId,
        resourceOrganizationId: organizationId,
        authorizedCompanyIds: [companyId],
        resourceCompanyId: companyId,
      })
    ).toEqual({ allowed: true, code: "ok", terrainUsed: false });
  });

  it("denies direction when the capability is not effective or the membership is explicitly inactive", () => {
    expect(
      evaluateHororaApprovalQueueAccess({
        portalRole: "direction",
        capability: "approve_anomalies",
        membershipStatus: "active",
        scopedAllowed: false,
        terrainPermission: true,
        sessionOrganizationId: organizationId,
      }).code
    ).toBe("forbidden");

    for (const membershipStatus of ["inactive", "suspended", "revoked"] as const) {
      expect(
        evaluateHororaApprovalQueueAccess({
          portalRole: "direction",
          capability: "approve_anomalies",
          membershipStatus,
          scopedAllowed: true,
          terrainPermission: true,
          sessionOrganizationId: organizationId,
        }).code
      ).toBe("membership_inactive");
    }
  });

  it("denies an employee who only has the terrain permission", () => {
    expect(hororaPortalRoleAllows("employe", "approve_anomalies")).toBe(false);
    expect(
      evaluateHororaApprovalQueueAccess({
        portalRole: "employe",
        capability: "approve_anomalies",
        membershipStatus: "active",
        scopedAllowed: false,
        terrainPermission: true,
        sessionOrganizationId: organizationId,
        authorizedCompanyIds: [companyId],
        resourceCompanyId: companyId,
      })
    ).toMatchObject({ allowed: false, code: "forbidden", terrainUsed: false });
  });

  it("does not authorize an admin automatically when the business capability is absent", () => {
    expect(
      evaluateHororaApprovalQueueAccess({
        portalRole: "admin",
        capability: "approve_anomalies",
        membershipStatus: "active",
        scopedAllowed: false,
        terrainPermission: true,
        sessionOrganizationId: organizationId,
      })
    ).toMatchObject({ allowed: false, code: "forbidden", terrainUsed: false });
    expect(
      evaluateHororaApprovalQueueAccess({
        portalRole: "admin",
        capability: "view_team",
        membershipStatus: "active",
        scopedAllowed: true,
        terrainPermission: true,
      }).code
    ).toBe("forbidden");
  });

  it("denies another organization or a company outside the authorized set", () => {
    expect(
      evaluateHororaApprovalQueueAccess({
        portalRole: "direction",
        capability: "approve_anomalies",
        membershipStatus: "active",
        scopedAllowed: true,
        sessionOrganizationId: organizationId,
        resourceOrganizationId: otherOrganizationId,
        authorizedCompanyIds: [companyId],
        resourceCompanyId: companyId,
      }).code
    ).toBe("organization_mismatch");
    expect(
      evaluateHororaApprovalQueueAccess({
        portalRole: "direction",
        capability: "approve_anomalies",
        membershipStatus: "active",
        scopedAllowed: true,
        sessionOrganizationId: organizationId,
        resourceOrganizationId: organizationId,
        authorizedCompanyIds: [companyId],
        resourceCompanyId: otherCompanyId,
      }).code
    ).toBe("company_mismatch");
  });

  it("keeps the approval server check on approve_anomalies and leaves punch and view_own_hours unchanged", () => {
    const guard = read("src/app/api/horodateur/_shared.ts");
    const page = read("src/app/direction/horodateur/DirectionHorodateurClient.tsx");
    const matrix = read("src/app/lib/auth/horora-role-model.shared.ts");
    const punch = read("src/app/api/horodateur/punch/route.ts");
    const exceptions = read("src/app/api/direction/horodateur/exceptions/route.ts");
    const approve = read("src/app/api/direction/horodateur/exceptions/[id]/approve/route.ts");
    const refuse = read("src/app/api/direction/horodateur/exceptions/[id]/refuse/route.ts");

    expect(guard).toContain("evaluateHororaApprovalQueueAccess");
    expect(guard).toContain('capability !== "approve_anomalies" && !hasTerrainPermission');
    expect(guard).toContain('hasUserPermission(authenticated.user, "terrain", role)');
    expect(guard).toContain('hasUserPermission(user, "terrain", role)');
    expect(guard).not.toContain("Cloutier");
    expect(page).toContain('hororaPortalRoleAllows(role, "approve_anomalies")');
    expect(page).not.toContain('if (!canUseTerrain)');
    expect(exceptions).toContain('requireDirectionHorodateurAccess(req, "approve_anomalies"');
    expect(exceptions).toContain("organizationId: auth.organizationId");
    expect(exceptions).not.toContain('searchParams.get("organizationId")');
    expect(approve).toContain('requireDirectionHorodateurAccess(req, "approve_anomalies"');
    expect(refuse).toContain('requireDirectionHorodateurAccess(req, "approve_anomalies"');
    expect(punch).not.toContain("evaluateHororaApprovalQueueAccess");
    expect(punch).toContain('requireEmployeeHorodateurAccess(req, "punch_in_out")');
    expect(matrix).toContain('approve_anomalies: "role"');
    expect(matrix).toContain('view_own_hours: "deny"');
    expect(hororaPortalRoleAllows("direction", "view_own_hours")).toBe(false);
    expect(hororaPortalRoleAllows("direction", "punch_in_out")).toBe(false);
    expect(hororaPortalRoleAllows("direction", "approve_anomalies")).toBe(true);
  });

  it("keeps direction personal punch denied without a grant and allowed with a valid grant", () => {
    const employee = {
      authUserId,
      organizationId,
      organizationCompanyId: companyId,
      primaryCompany: "titan_produits_industriels",
      active: true,
    };
    const absent = evaluateHororaPersonalPunchGrant({
      portalRole: "direction",
      capability: "punch_in_out",
      callerAuthUserId: authUserId,
      sessionOrganizationId: organizationId,
      employee,
      grants: [],
      nowIso,
    });
    expect(absent.allowed).toBe(false);
    expect(absent.reason).toBe("grant_absent");

    const valid = evaluateHororaPersonalPunchGrant({
      portalRole: "direction",
      capability: "punch_in_out",
      callerAuthUserId: authUserId,
      sessionOrganizationId: organizationId,
      employee,
      grants: [
        {
          authUserId,
          organizationId,
          organizationCompanyId: companyId,
          companyCode: "titan_produits_industriels",
          capabilities: ["punch_in_out", "punch_break_meal"],
          status: "active",
          expiresAt: "2026-12-07T00:00:00.000Z",
          revokedAt: null,
        },
      ],
      nowIso,
    });
    expect(valid.allowed).toBe(true);
  });
});
