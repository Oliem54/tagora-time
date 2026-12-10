/**
 * User Central decision for the existing personal-punch grant.
 * It never changes a membership role and never writes a checkbox permission.
 */

export type PersonalPunchAdminAction = "grant" | "revoke";

export type PersonalPunchAdminTarget = {
  portalRole: "employe" | "direction" | "admin" | null;
  membershipActive: boolean;
  fichePresent: boolean;
  ficheActive: boolean;
  sameOrganization: boolean;
  companyCode: string | null;
};

export type PersonalPunchAdminDecision = {
  ok: boolean;
  writes: 0 | 1;
  code:
    | "employee_role_baseline"
    | "role_not_grantable"
    | "membership_inactive"
    | "fiche_missing"
    | "fiche_inactive"
    | "organization_mismatch"
    | "company_missing"
    | "ready";
  message: string;
};

export type PersonalPunchMemory = {
  status: "active" | "revoked";
  history: readonly ("granted" | "revoked")[];
};

/** Same state transitions as horora_record_personal_punch_grant, without a database. */
export function applyPersonalPunchMemory(
  current: PersonalPunchMemory | null,
  action: PersonalPunchAdminAction
): { current: PersonalPunchMemory | null; writes: 0 | 1; grantStatus: "active" | "revoked" | "absent" } {
  if (action === "grant" && current?.status === "active") {
    return { current, writes: 0, grantStatus: "active" };
  }
  if (action === "revoke" && current?.status !== "active") {
    return { current, writes: 0, grantStatus: current?.status === "revoked" ? "revoked" : "absent" };
  }
  if (action === "revoke" && current) {
    return {
      current: { status: "revoked", history: [...current.history, "revoked"] },
      writes: 1,
      grantStatus: "revoked",
    };
  }
  return {
    current: {
      status: "active",
      history: [...(current?.history ?? []), "granted"],
    },
    writes: 1,
    grantStatus: "active",
  };
}

export function decidePersonalPunchAuthorizationChange(
  target: PersonalPunchAdminTarget,
  _action: PersonalPunchAdminAction
): PersonalPunchAdminDecision {
  if (target.portalRole === "employe") {
    return {
      ok: false,
      writes: 0,
      code: "employee_role_baseline",
      message:
        "Le rôle Employé conserve déjà le pointage personnel lorsque la fiche est liée. Aucune autorisation séparée n'est écrite et le rôle ne change pas.",
    };
  }
  if (target.portalRole !== "direction" && target.portalRole !== "admin") {
    return {
      ok: false,
      writes: 0,
      code: "role_not_grantable",
      message: "Ce rôle ne reçoit pas d'autorisation de pointage personnel.",
    };
  }
  if (!target.membershipActive) {
    return {
      ok: false,
      writes: 0,
      code: "membership_inactive",
      message: "L'appartenance n'est pas active. Aucune autorisation n'est écrite.",
    };
  }
  if (!target.fichePresent) {
    return {
      ok: false,
      writes: 0,
      code: "fiche_missing",
      message:
        "Aucune fiche employé n'est liée à ce compte. Le pointage personnel reste bloqué.",
    };
  }
  if (!target.ficheActive) {
    return {
      ok: false,
      writes: 0,
      code: "fiche_inactive",
      message: "La fiche employé est inactive. Le pointage personnel reste bloqué.",
    };
  }
  if (!target.sameOrganization) {
    return {
      ok: false,
      writes: 0,
      code: "organization_mismatch",
      message: "La fiche n'appartient pas à l'organisation de cette session.",
    };
  }
  const company = target.companyCode?.trim() ?? "";
  if (!company || company === "all") {
    return {
      ok: false,
      writes: 0,
      code: "company_missing",
      message: "L'entreprise de la fiche est absente. Aucune autorisation globale n'est créée.",
    };
  }
  return {
    ok: true,
    writes: 1,
    code: "ready",
    message:
      _action === "revoke"
        ? "L'autorisation active peut être révoquée. Le rôle et les refus déjà enregistrés restent en place."
        : "L'autorisation de pointage personnel peut être ajoutée pour cette fiche, sans changer le rôle.",
  };
}
