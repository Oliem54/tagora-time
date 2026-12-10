import type { HororaEmployeeTimeCapability } from "@/app/lib/auth/horora-role-model.shared";

/**
 * Nominative personal punch grant for one existing direction membership.
 * It is not a portal role, not a second membership, and not a blanket
 * permission for every direction or admin user.
 */
export const HORORA_PERSONAL_PUNCH_GRANT_KIND = "horora_personal_punch_grant" as const;

export const HORORA_PERSONAL_PUNCH_CAPABILITIES = [
  "punch_in_out",
  "punch_break_meal",
] as const satisfies readonly HororaEmployeeTimeCapability[];

export type HororaPersonalPunchCapability =
  (typeof HORORA_PERSONAL_PUNCH_CAPABILITIES)[number];

export type HororaPersonalPunchGrantRecord = {
  authUserId: string | null;
  organizationId: string | null;
  organizationCompanyId: string | null;
  companyCode: string | null;
  capabilities: readonly string[] | null;
  status: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
};

export type HororaPersonalPunchEmployeeScope = {
  authUserId: string | null;
  organizationId: string | null;
  organizationCompanyId: string | null;
  primaryCompany: string | null;
  active: boolean;
};

export type HororaPersonalPunchDecisionReason =
  | "grant_active"
  | "role_not_direction"
  | "capability_not_personal_punch"
  | "employee_inactive"
  | "auth_user_mismatch"
  | "organization_mismatch"
  | "company_mismatch"
  | "grant_absent"
  | "grant_revoked"
  | "grant_expired"
  | "grant_inactive"
  | "grant_capability_missing"
  | "table_absent"
  | "lookup_failed";

export type HororaPersonalPunchDecision = {
  allowed: boolean;
  reason: HororaPersonalPunchDecisionReason;
};

export function isHororaPersonalPunchCapability(
  capability: string
): capability is HororaPersonalPunchCapability {
  return (
    capability === "punch_in_out" || capability === "punch_break_meal"
  );
}

export function isHororaPersonalPunchGrantTableAbsent(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code =
    typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : "";
  const message =
    typeof (error as { message?: unknown }).message === "string"
      ? (error as { message: string }).message
      : "";
  const details =
    typeof (error as { details?: unknown }).details === "string"
      ? (error as { details: string }).details
      : "";
  const text = `${message} ${details}`.toLowerCase();
  if (code === "42P01" || code === "PGRST205") return true;
  return (
    text.includes("horora_personal_punch_grants") &&
    (text.includes("does not exist") ||
      text.includes("could not find") ||
      text.includes("schema cache"))
  );
}

function sameId(left: string | null | undefined, right: string | null | undefined) {
  const a = left?.trim() ?? "";
  const b = right?.trim() ?? "";
  return a.length > 0 && a === b;
}

function capabilityListed(
  capabilities: readonly string[] | null | undefined,
  capability: HororaPersonalPunchCapability
) {
  return (capabilities ?? []).some((item) => item === capability);
}

function isPersonalClockCapability(
  capability: string
): capability is HororaPersonalPunchCapability | "view_own_hours" | "request_own_correction" {
  return (
    isHororaPersonalPunchCapability(capability) ||
    capability === "view_own_hours" ||
    capability === "request_own_correction"
  );
}

function grantCoversCapability(
  grant: HororaPersonalPunchGrantRecord,
  capability: HororaPersonalPunchCapability | "view_own_hours" | "request_own_correction"
) {
  if (capability === "view_own_hours" || capability === "request_own_correction") {
    return (
      capabilityListed(grant.capabilities, "punch_in_out") &&
      capabilityListed(grant.capabilities, "punch_break_meal")
    );
  }
  if (!capabilityListed(grant.capabilities, capability)) return false;
  if (capability === "punch_in_out") {
    return capabilityListed(grant.capabilities, "punch_break_meal");
  }
  return true;
}

export function hororaPersonalPunchRefusalMessage(
  reason: HororaPersonalPunchDecisionReason
): string {
  switch (reason) {
    case "grant_absent":
      return "L'autorisation de pointage personnel est absente pour ce compte. Le rôle de direction, d'administration ou de propriétaire ne l'accorde pas.";
    case "grant_revoked":
      return "L'autorisation de pointage personnel est révoquée.";
    case "grant_expired":
      return "L'autorisation de pointage personnel est expirée.";
    case "grant_inactive":
      return "L'autorisation de pointage personnel est inactive.";
    case "grant_capability_missing":
      return "L'autorisation de pointage personnel ne couvre pas cette action.";
    case "employee_inactive":
      return "La fiche employé est inactive. Le pointage personnel est bloqué.";
    case "auth_user_mismatch":
      return "La fiche employé n'est pas liée à ce compte.";
    case "organization_mismatch":
    case "company_mismatch":
      return "La fiche employé ne correspond pas à l'entreprise de cette session.";
    default:
      return "Le pointage personnel n'est pas autorisé pour ce compte.";
  }
}

function isExpired(expiresAt: string | null, nowIso: string) {
  if (!expiresAt?.trim()) return false;
  const expiresMs = Date.parse(expiresAt);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(expiresMs) || !Number.isFinite(nowMs)) return true;
  return expiresMs <= nowMs;
}

function scopedGrants(
  grants: readonly HororaPersonalPunchGrantRecord[],
  callerAuthUserId: string,
  employee: HororaPersonalPunchEmployeeScope
) {
  return grants.filter(
    (grant) =>
      sameId(grant.authUserId, callerAuthUserId) &&
      sameId(grant.organizationId, employee.organizationId) &&
      sameId(grant.organizationCompanyId, employee.organizationCompanyId) &&
      (grant.companyCode?.trim() ?? "") === (employee.primaryCompany?.trim() ?? "") &&
      (grant.companyCode?.trim() ?? "") !== "all"
  );
}

export function evaluateHororaPersonalPunchGrant(input: {
  portalRole: string | null | undefined;
  capability: string;
  callerAuthUserId: string;
  sessionOrganizationId?: string | null;
  employee: HororaPersonalPunchEmployeeScope;
  grants: readonly HororaPersonalPunchGrantRecord[];
  nowIso: string;
  lookupFailed?: "table_absent" | "lookup_failed" | null;
}): HororaPersonalPunchDecision {
  if (input.lookupFailed) {
    return { allowed: false, reason: input.lookupFailed };
  }
  if (input.portalRole !== "direction" && input.portalRole !== "admin") {
    return { allowed: false, reason: "role_not_direction" };
  }
  if (!isPersonalClockCapability(input.capability)) {
    return { allowed: false, reason: "capability_not_personal_punch" };
  }
  const capability = input.capability;
  if (!input.employee.active) {
    return { allowed: false, reason: "employee_inactive" };
  }
  if (!sameId(input.employee.authUserId, input.callerAuthUserId)) {
    return { allowed: false, reason: "auth_user_mismatch" };
  }
  if (
    input.sessionOrganizationId?.trim() &&
    !sameId(input.sessionOrganizationId, input.employee.organizationId)
  ) {
    return { allowed: false, reason: "organization_mismatch" };
  }
  if (
    !input.employee.organizationId?.trim() ||
    !input.employee.organizationCompanyId?.trim() ||
    !input.employee.primaryCompany?.trim()
  ) {
    return { allowed: false, reason: "company_mismatch" };
  }

  const matches = scopedGrants(input.grants, input.callerAuthUserId, input.employee);
  if (matches.length === 0) {
    return { allowed: false, reason: "grant_absent" };
  }

  const usable = matches.find(
    (grant) =>
      grant.status === "active" &&
      !grant.revokedAt?.trim() &&
      !isExpired(grant.expiresAt, input.nowIso) &&
      grantCoversCapability(grant, capability)
  );
  if (usable) {
    return { allowed: true, reason: "grant_active" };
  }

  if (matches.some((grant) => grant.status === "revoked" || Boolean(grant.revokedAt?.trim()))) {
    return { allowed: false, reason: "grant_revoked" };
  }
  if (
    matches.some(
      (grant) => grant.status === "expired" || isExpired(grant.expiresAt, input.nowIso)
    )
  ) {
    return { allowed: false, reason: "grant_expired" };
  }
  if (matches.some((grant) => grant.status === "active")) {
    return { allowed: false, reason: "grant_capability_missing" };
  }
  return { allowed: false, reason: "grant_inactive" };
}
