/**
 * Approval-queue decision. Terrain stays the employee punch gate.
 * This function does not grant approve_anomalies and does not grant terrain.
 * A caller supplies the capability decision already made by the portal role
 * or by an existing employee supervisor grant.
 */

import {
  hororaPortalRoleAllows,
  type HororaAccessCapability,
} from "@/app/lib/auth/horora-role-model.shared";
import type { AppRole } from "@/app/lib/auth/roles";

export const HORORA_APPROVAL_QUEUE_CAPABILITY = "approve_anomalies" as const;

export type HororaApprovalQueueCode =
  | "ok"
  | "forbidden"
  | "membership_inactive"
  | "organization_mismatch"
  | "company_mismatch";

export type HororaApprovalQueueDecision = {
  allowed: boolean;
  code: HororaApprovalQueueCode;
  terrainUsed: false;
};

function requiredText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function deny(code: Exclude<HororaApprovalQueueCode, "ok">): HororaApprovalQueueDecision {
  return { allowed: false, code, terrainUsed: false };
}

export function evaluateHororaApprovalQueueAccess(input: {
  portalRole: AppRole | null | undefined;
  capability?: HororaAccessCapability;
  membershipStatus?: string | null;
  scopedAllowed: boolean;
  terrainPermission?: boolean;
  sessionOrganizationId?: string | null;
  resourceOrganizationId?: string | null;
  authorizedCompanyIds?: readonly string[] | null;
  resourceCompanyId?: string | null;
}): HororaApprovalQueueDecision {
  void input.terrainPermission;

  const membershipStatus = requiredText(input.membershipStatus)?.toLowerCase() ?? null;
  if (membershipStatus && membershipStatus !== "active") {
    return deny("membership_inactive");
  }

  if (input.capability && input.capability !== HORORA_APPROVAL_QUEUE_CAPABILITY) {
    return deny("forbidden");
  }

  if (!input.scopedAllowed) {
    return deny("forbidden");
  }

  if (
    input.portalRole !== "employe" &&
    !hororaPortalRoleAllows(input.portalRole, HORORA_APPROVAL_QUEUE_CAPABILITY)
  ) {
    return deny("forbidden");
  }

  const sessionOrganizationId = requiredText(input.sessionOrganizationId);
  const resourceOrganizationId = requiredText(input.resourceOrganizationId);
  if (resourceOrganizationId && resourceOrganizationId !== sessionOrganizationId) {
    return deny("organization_mismatch");
  }

  const resourceCompanyId = requiredText(input.resourceCompanyId);
  if (resourceCompanyId) {
    const authorized = (input.authorizedCompanyIds ?? [])
      .map((companyId) => requiredText(companyId))
      .filter((companyId): companyId is string => Boolean(companyId));
    if (!authorized.includes(resourceCompanyId)) {
      return deny("company_mismatch");
    }
  }

  return { allowed: true, code: "ok", terrainUsed: false };
}
