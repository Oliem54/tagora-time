import { describe, expect, it } from "vitest";

import { planAuthoritativePortalRoleCommit } from "@/app/lib/employee-onboarding-tenant.shared";
import { hororaPortalRoleAllows } from "@/app/lib/auth/horora-role-model.shared";
import {
  adaptAuthorizedModuleDirectory,
  HORORA_AUTHORIZED_DIRECTORY_TECHNICAL_KEY,
} from "@/app/lib/auth/horora-authorized-module-directory.shared";
import { authorizeHororaDirectoryReader } from "@/app/lib/auth/horora-authorized-module-directory-client.shared";

const TENANT = "tenant_local_user_central";
const ORG = "org_local_user_central";
const OTHER_ORG = "org_local_user_central_other";
const NUSER = `nuser_${"a".repeat(32)}`;
const AUTH_USER = "00000000-0000-4000-8000-0000000000b1";
const ACTOR = "00000000-0000-4000-8000-0000000000b2";

function directoryEntry(organizationId: string) {
  return {
    userId: NUSER,
    displayName: "Utilisateur fictif local",
    contactEmail: "fictional.local@example.test",
    technicalKey: HORORA_AUTHORIZED_DIRECTORY_TECHNICAL_KEY,
    status: "ACTIVE" as const,
    organizationId,
    tenantId: TENANT,
    nexusRoleKey: "NEXUS_ENTRY_MEMBER",
  };
}

describe("local HORORA user central discovery", () => {
  it("shows the canonical Nexus user before any local role exists", () => {
    const view = adaptAuthorizedModuleDirectory({
      directory: {
        technicalKey: HORORA_AUTHORIZED_DIRECTORY_TECHNICAL_KEY,
        connected: true,
        entries: [directoryEntry(ORG), { ...directoryEntry(OTHER_ORG), userId: `nuser_${"b".repeat(32)}` }],
      },
      dossiers: [],
      memberships: [],
      scope: {
        tenantId: TENANT,
        organizationId: ORG,
        moduleKey: HORORA_AUTHORIZED_DIRECTORY_TECHNICAL_KEY,
      },
    });
    expect(view.rows.map((row) => row.nexusUserId)).toEqual([NUSER]);
    const row = view.rows[0];
    expect(row?.displayName).toBe("Utilisateur fictif local");
    expect(row?.contactEmail).toBe("fictional.local@example.test");
    expect(row?.membershipRole).toBeNull();
    expect(row?.portalRole).toBeNull();
    expect(row?.sections.every((section) => section.checked === false)).toBe(true);
    expect(row?.sections.every((section) => section.grantedByNexusRole === false)).toBe(true);
  });

  it("lets a HORORA administrator assign employe and keeps business rights local", () => {
    expect(authorizeHororaDirectoryReader("admin")).toBe(true);
    expect(authorizeHororaDirectoryReader("employe")).toBe(false);
    expect(authorizeHororaDirectoryReader("NEXUS_ADMIN")).toBe(false);

    const refused = planAuthoritativePortalRoleCommit({
      source: "admin_portal_account",
      actorRole: null,
      actorUserId: ACTOR,
      actorOrganizationId: ORG,
      targetAuthUserId: AUTH_USER,
      requestedRole: "employe",
      existingMemberships: [],
      preserveExistingRole: false,
      blockSelf: true,
    });
    expect(refused.ok).toBe(false);

    const ownerRefused = planAuthoritativePortalRoleCommit({
      source: "admin_portal_account",
      actorRole: "admin",
      actorUserId: ACTOR,
      actorOrganizationId: ORG,
      targetAuthUserId: AUTH_USER,
      requestedRole: "organization_owner",
      existingMemberships: [],
      preserveExistingRole: false,
      blockSelf: true,
    });
    expect(ownerRefused.ok).toBe(false);

    const assigned = planAuthoritativePortalRoleCommit({
      source: "admin_portal_account",
      actorRole: "admin",
      actorUserId: ACTOR,
      actorOrganizationId: ORG,
      targetAuthUserId: AUTH_USER,
      requestedRole: "employe",
      existingMemberships: [],
      preserveExistingRole: false,
      blockSelf: true,
    });
    expect(assigned.ok).toBe(true);
    if (!assigned.ok) return;
    expect(assigned.role).toBe("employe");

    const view = adaptAuthorizedModuleDirectory({
      directory: {
        technicalKey: HORORA_AUTHORIZED_DIRECTORY_TECHNICAL_KEY,
        connected: true,
        entries: [directoryEntry(ORG)],
      },
      dossiers: [
        {
          dossierId: 1,
          displayName: "Utilisateur fictif local",
          contactEmail: "fictional.local@example.test",
          active: true,
          authUserId: AUTH_USER,
        },
      ],
      memberships: [
        {
          membershipId: "mem_local_fictional",
          authUserId: AUTH_USER,
          role: "employe",
          status: "active",
        },
      ],
      canonicalLinks: [
        {
          nexusUserId: NUSER,
          authUserId: AUTH_USER,
          organizationId: ORG,
          disabledAt: null,
        },
      ],
      scope: {
        tenantId: TENANT,
        organizationId: ORG,
        moduleKey: HORORA_AUTHORIZED_DIRECTORY_TECHNICAL_KEY,
      },
    });
    const row = view.rows[0];
    expect(row?.membershipRole).toBe("employe");
    expect(row?.portalRole).toBe("employe");
    expect(row?.sections.find((section) => section.id === "pointage")?.checked).toBe(true);
    expect(row?.sections.find((section) => section.id === "finance")?.checked).toBe(false);
    expect(row?.sections.find((section) => section.id === "administration")?.checked).toBe(false);
    expect(hororaPortalRoleAllows("employe", "punch_in_out")).toBe(true);
    expect(hororaPortalRoleAllows("employe", "admin_finance")).toBe(false);
    expect(hororaPortalRoleAllows("employe", "manage_employees")).toBe(false);
  });

  it("hides the user from another organization membership write", () => {
    const foreign = planAuthoritativePortalRoleCommit({
      source: "admin_portal_account",
      actorRole: "admin",
      actorUserId: ACTOR,
      actorOrganizationId: ORG,
      targetAuthUserId: AUTH_USER,
      requestedRole: "employe",
      existingMemberships: [
        {
          id: "mem_other",
          organization_id: OTHER_ORG,
          user_id: AUTH_USER,
          role: "employe",
          status: "active",
          is_default: true,
        },
      ],
      preserveExistingRole: false,
      blockSelf: true,
    });
    expect(foreign.ok).toBe(false);
    if (foreign.ok) return;
    expect(foreign.code).toBe("cross_tenant_conflict");
  });
});
