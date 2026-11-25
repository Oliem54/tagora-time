import { describe, expect, it } from "vitest";

import {
  buildHororaPermissionSections,
  HORORA_PERMISSION_SECTION_IDS,
  refuseHororaPermissionSectionWrite,
} from "@/app/lib/auth/horora-authorized-module-directory.shared";
import {
  prepareLocalEmployeePilotAssignment,
  type LocalEmployeePilotEvidence,
} from "@/app/lib/auth/horora-local-employee-pilot.shared";

const NUSER = `nuser_${"c".repeat(32)}`;
const ACTOR = "00000000-0000-4000-8000-0000000000c1";
const TARGET = "00000000-0000-4000-8000-0000000000c2";
const HORORA_ORG = "00000000-0000-4000-8000-0000000000c3";
const NEXUS_ORG = "org_local_pilot";
const TENANT = "tenant_local_pilot";

function evidence(
  partial?: Partial<LocalEmployeePilotEvidence>
): LocalEmployeePilotEvidence {
  return {
    canonicalNexusUserId: NUSER,
    nexusAccessStatus: "ACTIVE",
    nexusOrganizationId: NEXUS_ORG,
    nexusTenantId: TENANT,
    organizationMap: {
      nexusOrganizationId: NEXUS_ORG,
      nexusTenantId: TENANT,
      hororaOrganizationId: HORORA_ORG,
      status: "active",
    },
    actorAuthUserId: ACTOR,
    actorOrganizationId: HORORA_ORG,
    actorMembershipRole: "organization_admin",
    targetAuthUserId: TARGET,
    targetMemberships: [],
    ...partial,
  };
}

describe("HORORA User Central V1 controls", () => {
  it("classifies V1, voluntarily disabled, and out-of-scope sections without recording them", () => {
    const sections = buildHororaPermissionSections({
      portalRole: "employe",
      validatedPermissions: ["commissions", "documents"],
    });
    expect(sections.map((section) => section.id)).toEqual([...HORORA_PERMISSION_SECTION_IDS]);
    expect(sections.every((section) => section.recordedByThisScreen === false)).toBe(true);
    expect(sections.find((section) => section.id === "pointage")).toMatchObject({
      controlClass: "v1_role_derived",
      savePath: "local_employe_membership",
      checked: true,
      recordedByThisScreen: false,
    });
    for (const id of ["finance", "remuneration", "paie_lecture", "paie_gestion", "administration"]) {
      expect(sections.find((section) => section.id === id)?.controlClass).toBe(
        "voluntarily_disabled"
      );
    }
    for (const id of ["documents", "dossiers", "livraisons", "ressources", "commissions"]) {
      expect(sections.find((section) => section.id === id)?.controlClass).toBe("out_of_v1");
      expect(sections.find((section) => section.id === id)?.savePath).toBe("none");
    }
  });

  it("refuses every checkbox write", () => {
    expect(refuseHororaPermissionSectionWrite("pointage")).toMatchObject({
      ok: false,
      recorded: false,
      writes: 0,
      status: 409,
    });
    expect(refuseHororaPermissionSectionWrite("finance").recorded).toBe(false);
    expect(refuseHororaPermissionSectionWrite("commissions").recorded).toBe(false);
    expect(refuseHororaPermissionSectionWrite("inconnue")).toMatchObject({
      ok: false,
      recorded: false,
      status: 400,
      code: "section_unknown",
    });
  });
});

describe("local employe pilot preparation", () => {
  it("prepares one employe membership and writes nothing", () => {
    const prepared = prepareLocalEmployeePilotAssignment(evidence());
    expect(prepared).toMatchObject({
      ready: true,
      writes: 0,
      authorizationRequired: true,
      membershipPresent: false,
      action: "insert",
      role: "employe",
      grantsAdmin: false,
      businessPermissions: [],
      hororaOrganizationId: HORORA_ORG,
    });
  });

  it("keeps an existing employe membership unchanged", () => {
    const prepared = prepareLocalEmployeePilotAssignment(
      evidence({
        targetMemberships: [
          {
            id: "mem_local",
            organization_id: HORORA_ORG,
            user_id: TARGET,
            role: "employe",
            status: "active",
            is_default: true,
          },
        ],
      })
    );
    expect(prepared).toMatchObject({
      ready: true,
      writes: 0,
      membershipPresent: true,
      action: "noop",
      role: "employe",
      grantsAdmin: false,
    });
  });

  it("requires a canonical Nexus authorization", () => {
    expect(
      prepareLocalEmployeePilotAssignment(evidence({ canonicalNexusUserId: "service@example.test" }))
    ).toMatchObject({ ready: false, writes: 0, code: "canonical_identity_required" });
    expect(
      prepareLocalEmployeePilotAssignment(evidence({ nexusAccessStatus: "REVOKED" }))
    ).toMatchObject({ ready: false, code: "canonical_identity_required" });
  });

  it("requires one active local organization map", () => {
    expect(
      prepareLocalEmployeePilotAssignment(evidence({ organizationMap: null }))
    ).toMatchObject({ ready: false, writes: 0, code: "organization_map_required" });
    expect(
      prepareLocalEmployeePilotAssignment(
        evidence({
          organizationMap: {
            nexusOrganizationId: NEXUS_ORG,
            nexusTenantId: TENANT,
            hororaOrganizationId: HORORA_ORG,
            status: "disabled",
          },
        })
      )
    ).toMatchObject({ ready: false, code: "organization_map_required" });
  });

  it("accepts the stored local owner and administrator roles", () => {
    expect(
      prepareLocalEmployeePilotAssignment(evidence({ actorMembershipRole: "organization_owner" }))
    ).toMatchObject({ ready: true, writes: 0, role: "employe", grantsAdmin: false });
    expect(
      prepareLocalEmployeePilotAssignment(evidence({ actorMembershipRole: "admin" }))
    ).toMatchObject({ ready: false, writes: 0, code: "local_admin_required" });
  });

  it("accepts only a local HORORA administrator of the mapped organization", () => {
    expect(
      prepareLocalEmployeePilotAssignment(evidence({ actorMembershipRole: "direction" }))
    ).toMatchObject({ ready: false, writes: 0, code: "local_admin_required" });
    expect(
      prepareLocalEmployeePilotAssignment(
        evidence({ actorOrganizationId: "00000000-0000-4000-8000-0000000000c9" })
      )
    ).toMatchObject({ ready: false, code: "local_admin_required" });
    expect(
      prepareLocalEmployeePilotAssignment(evidence({ actorAuthUserId: null }))
    ).toMatchObject({ ready: false, code: "local_admin_required" });
  });

  it("refuses another organization and an existing protected role", () => {
    expect(
      prepareLocalEmployeePilotAssignment(
        evidence({
          nexusOrganizationId: "org_other",
        })
      )
    ).toMatchObject({ ready: false, writes: 0, code: "cross_organization_refused" });
    expect(
      prepareLocalEmployeePilotAssignment(
        evidence({
          targetMemberships: [
            {
              id: "mem_other",
              organization_id: "00000000-0000-4000-8000-0000000000c9",
              user_id: TARGET,
              role: "employe",
              status: "active",
              is_default: true,
            },
          ],
        })
      )
    ).toMatchObject({ ready: false, code: "cross_organization_refused" });
    expect(
      prepareLocalEmployeePilotAssignment(
        evidence({
          targetMemberships: [
            {
              id: "mem_admin",
              organization_id: HORORA_ORG,
              user_id: TARGET,
              role: "admin",
              status: "active",
              is_default: true,
            },
          ],
        })
      )
    ).toMatchObject({
      ready: false,
      writes: 0,
      grantsAdmin: false,
      code: "existing_role_preserved",
    });
  });
});
