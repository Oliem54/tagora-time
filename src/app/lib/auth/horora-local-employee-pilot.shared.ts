/**
 * Preparation only. This module decides whether a later GO may create one
 * local employe membership. It never writes a membership, a role, or a session.
 */

import { planAuthoritativePortalRoleCommit } from "@/app/lib/employee-onboarding-tenant.shared";
import type { OnboardingMembershipRow } from "@/app/lib/employee-onboarding-tenant.shared";
import { isCanonicalNexusUserId } from "@/app/lib/auth/horora-authorized-module-directory.shared";
import { mapOrganizationMembershipRoleToAppRole } from "@/app/lib/auth/organization-role-mapping.shared";

export type HororaNexusAccessStatus =
  | "ACTIVE"
  | "PENDING"
  | "SUSPENDED"
  | "REVOKED"
  | "ABSENT";

export type LocalEmployeePilotOrganizationMap = {
  nexusOrganizationId: string;
  nexusTenantId: string | null;
  hororaOrganizationId: string;
  status: string;
};

export type LocalEmployeePilotEvidence = {
  canonicalNexusUserId: string | null;
  nexusAccessStatus: HororaNexusAccessStatus | null;
  nexusOrganizationId: string | null;
  nexusTenantId: string | null;
  organizationMap: LocalEmployeePilotOrganizationMap | null;
  actorAuthUserId: string | null;
  actorOrganizationId: string | null;
  actorMembershipRole: string | null;
  targetAuthUserId: string | null;
  targetMemberships: readonly OnboardingMembershipRow[];
};

export type LocalEmployeePilotPreparation =
  | {
      ready: false;
      writes: 0;
      membershipPresent: false;
      grantsAdmin: false;
      code: string;
      error: string;
    }
  | {
      ready: true;
      writes: 0;
      authorizationRequired: true;
      membershipPresent: boolean;
      action: "insert" | "noop";
      role: "employe";
      grantsAdmin: false;
      businessPermissions: readonly [];
      hororaOrganizationId: string;
      procedure: readonly string[];
    };

function refuse(code: string, error: string): LocalEmployeePilotPreparation {
  return {
    ready: false,
    writes: 0,
    membershipPresent: false,
    grantsAdmin: false,
    code,
    error,
  };
}

function sameText(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = left?.trim() ?? "";
  const b = right?.trim() ?? "";
  return a.length > 0 && a === b;
}

export function prepareLocalEmployeePilotAssignment(
  input: LocalEmployeePilotEvidence
): LocalEmployeePilotPreparation {
  if (
    !isCanonicalNexusUserId(input.canonicalNexusUserId) ||
    input.nexusAccessStatus !== "ACTIVE" ||
    !input.nexusOrganizationId?.trim() ||
    !input.nexusTenantId?.trim()
  ) {
    return refuse(
      "canonical_identity_required",
      "L'identité canonique doit déjà être autorisée par Nexus sur une organisation et un tenant."
    );
  }

  const map = input.organizationMap;
  if (
    !map ||
    map.status !== "active" ||
    !map.hororaOrganizationId.trim() ||
    !map.nexusOrganizationId.trim() ||
    !map.nexusTenantId?.trim()
  ) {
    return refuse(
      "organization_map_required",
      "L'organisation locale HORORA doit avoir une carte active vers l'organisation Nexus."
    );
  }

  if (
    !sameText(map.nexusOrganizationId, input.nexusOrganizationId) ||
    !sameText(map.nexusTenantId, input.nexusTenantId)
  ) {
    return refuse(
      "cross_organization_refused",
      "L'accès Nexus et la carte locale ne désignent pas la même organisation."
    );
  }

  const hororaOrganizationId = map.hororaOrganizationId.trim();
  const actorAppRole = mapOrganizationMembershipRoleToAppRole(input.actorMembershipRole);
  if (
    actorAppRole !== "admin" ||
    !input.actorAuthUserId?.trim() ||
    !sameText(input.actorOrganizationId, hororaOrganizationId)
  ) {
    return refuse(
      "local_admin_required",
      "Seul un propriétaire ou un administrateur local HORORA de cette organisation peut préparer l'attribution."
    );
  }

  if (!input.targetAuthUserId?.trim() || input.targetAuthUserId === input.actorAuthUserId) {
    return refuse(
      "target_identity_required",
      "La cible doit être un compte local distinct de l'administrateur."
    );
  }

  const foreign = input.targetMemberships.filter(
    (row) => row.organization_id !== hororaOrganizationId
  );
  if (foreign.length > 0) {
    return refuse(
      "cross_organization_refused",
      "Une appartenance d'une autre organisation interdit l'attribution."
    );
  }

  const sameOrg = input.targetMemberships.filter(
    (row) => row.organization_id === hororaOrganizationId
  );
  if (sameOrg.length > 1) {
    return refuse(
      "membership_ambiguous",
      "Plusieurs appartenances locales existent pour cette organisation. Aucune écriture n'est préparée."
    );
  }

  const current = sameOrg[0] ?? null;
  if (current && (current.role !== "employe" || current.status !== "active")) {
    return refuse(
      "existing_role_preserved",
      "Une appartenance locale existante n'est pas modifiée par cette préparation."
    );
  }

  const plan = planAuthoritativePortalRoleCommit({
    source: "admin_portal_account",
    actorRole: "admin",
    actorUserId: input.actorAuthUserId,
    actorOrganizationId: hororaOrganizationId,
    targetAuthUserId: input.targetAuthUserId,
    requestedRole: "employe",
    existingMemberships: [...input.targetMemberships],
    preserveExistingRole: true,
    blockSelf: true,
  });
  if (!plan.ok) {
    return refuse(plan.code, plan.error);
  }
  if (plan.role !== "employe" || (plan.action !== "insert" && plan.action !== "noop")) {
    return refuse(
      "implicit_admin_refused",
      "La préparation n'accorde aucun droit administratif implicite."
    );
  }

  return {
    ready: true,
    writes: 0,
    authorizationRequired: true,
    membershipPresent: plan.action === "noop",
    action: plan.action,
    role: "employe",
    grantsAdmin: false,
    businessPermissions: [],
    hororaOrganizationId,
    procedure: [
      "Confirmer l'identité canonique ACTIVE sur l'organisation Nexus mappée.",
      "Confirmer la carte active vers l'organisation locale HORORA.",
      "Confirmer l'administrateur local HORORA de cette organisation.",
      plan.action === "noop"
        ? "Conserver l'appartenance employe déjà active. Aucune écriture."
        : "Écrire une seule appartenance employe active sur cette organisation, après un GO distinct.",
      "N'accorder aucun droit admin, finance, paie ou commission.",
      "Laisser le callback membership_missing tant que l'écriture n'est pas autorisée.",
    ],
  };
}
