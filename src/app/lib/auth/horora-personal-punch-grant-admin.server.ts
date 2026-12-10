import "server-only";

import { mapOrganizationMembershipRoleToAppRole } from "@/app/lib/auth/organization-role-mapping.shared";
import {
  decidePersonalPunchAuthorizationChange,
  type PersonalPunchAdminAction,
} from "@/app/lib/auth/horora-personal-punch-grant-admin.shared";
import { isHororaPersonalPunchGrantTableAbsent } from "@/app/lib/auth/horora-personal-punch-grant.shared";
import { lookupHororaPersonalPunchGrants } from "@/app/lib/auth/horora-personal-punch-grant.server";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";

type MembershipRow = {
  id: string;
  user_id: string;
  organization_id: string;
  role: string;
  status: string;
};

type FicheRow = {
  id: number;
  auth_user_id: string | null;
  organization_id: string | null;
  organization_company_id: string | null;
  primary_company: string | null;
  actif: boolean | null;
};

export type PersonalPunchAdminResult = {
  ok: boolean;
  recorded: boolean;
  writes: number;
  code: string;
  message: string;
  status: number;
  grantStatus?: "active" | "revoked" | "absent" | "role_baseline" | "table_absent";
};

function result(
  partial: Omit<PersonalPunchAdminResult, "recorded"> & { recorded?: boolean }
): PersonalPunchAdminResult {
  return { recorded: partial.writes > 0, ...partial };
}

async function loadTarget(membershipId: string, organizationId: string) {
  const admin = createAdminSupabaseClient();
  const membershipQuery = await admin
    .from("organization_memberships")
    .select("id,user_id,organization_id,role,status")
    .eq("id", membershipId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (membershipQuery.error || !membershipQuery.data) {
    return { ok: false as const, failure: result({ ok: false, writes: 0, code: "membership_not_found", message: "Appartenance introuvable dans cette organisation.", status: 404 }) };
  }
  const membership = membershipQuery.data as MembershipRow;
  const fichesQuery = await admin
    .from("chauffeurs")
    .select("id,auth_user_id,organization_id,organization_company_id,primary_company,actif")
    .eq("auth_user_id", membership.user_id)
    .eq("organization_id", organizationId);
  if (fichesQuery.error) {
    return { ok: false as const, failure: result({ ok: false, writes: 0, code: "fiche_lookup_failed", message: "La fiche employé n'a pas pu être lue.", status: 503 }) };
  }
  const fiches = (fichesQuery.data ?? []) as FicheRow[];
  const active = fiches.filter((row) => row.actif);
  const fiche = active.length === 1 ? active[0] : fiches.length === 1 ? fiches[0] : null;
  if (active.length > 1) {
    return { ok: false as const, failure: result({ ok: false, writes: 0, code: "fiche_ambiguous", message: "Plusieurs fiches actives sont liées à ce compte. Aucune autorisation n'est écrite.", status: 409 }) };
  }
  return { ok: true as const, admin, membership, fiche };
}

export async function readPersonalPunchAuthorization(input: {
  membershipId: string;
  organizationId: string;
}): Promise<PersonalPunchAdminResult> {
  let loaded: Awaited<ReturnType<typeof loadTarget>>;
  try {
    loaded = await loadTarget(input.membershipId, input.organizationId);
  } catch {
    return result({
      ok: false,
      writes: 0,
      code: "table_absent",
      message: "La préparation d'autorisation n'est pas disponible.",
      status: 503,
      grantStatus: "table_absent",
    });
  }
  if (!loaded.ok) return loaded.failure;
  const portalRole = mapOrganizationMembershipRoleToAppRole(loaded.membership.role);
  if (portalRole === "employe") {
    return result({
      ok: true,
      writes: 0,
      code: "employee_role_baseline",
      message: "Le rôle Employé conserve le pointage personnel lorsque la fiche est liée et active.",
      status: 200,
      grantStatus: "role_baseline",
    });
  }
  if (!loaded.fiche) {
    return result({
      ok: true,
      writes: 0,
      code: "fiche_missing",
      message: "Aucune fiche employé liée. Le pointage personnel reste bloqué.",
      status: 200,
      grantStatus: "absent",
    });
  }
  const lookup = await lookupHororaPersonalPunchGrants(loaded.membership.user_id);
  if (!lookup.ok) {
    return result({
      ok: false,
      writes: 0,
      code: lookup.reason,
      message:
        lookup.reason === "table_absent"
          ? "La table d'autorisation est préparée et n'est pas encore installée. Aucune écriture n'a été faite."
          : "L'autorisation n'a pas pu être lue.",
      status: lookup.reason === "table_absent" ? 200 : 503,
      grantStatus: lookup.reason === "table_absent" ? "table_absent" : undefined,
    });
  }
  const matching = lookup.rows.filter(
    (row) =>
      row.organizationId === loaded.membership.organization_id &&
      row.organizationCompanyId === loaded.fiche?.organization_company_id &&
      row.companyCode === loaded.fiche?.primary_company
  );
  const active = matching.some((row) => row.status === "active" && !row.revokedAt);
  const revoked = matching.some((row) => row.status === "revoked" || Boolean(row.revokedAt));
  return result({
    ok: true,
    writes: 0,
    code: active ? "grant_active" : revoked ? "grant_revoked" : "grant_absent",
    message: active
      ? "Une autorisation de pointage personnel est active. Le rôle n'a pas changé."
      : revoked
        ? "L'autorisation de pointage personnel est révoquée. Le refus est conservé."
        : "Aucune autorisation de pointage personnel. Le rôle ne l'accorde pas.",
    status: 200,
    grantStatus: active ? "active" : revoked ? "revoked" : "absent",
  });
}

export async function changePersonalPunchAuthorization(input: {
  membershipId: string;
  organizationId: string;
  actorAuthUserId: string;
  action: PersonalPunchAdminAction;
}): Promise<PersonalPunchAdminResult> {
  let loaded: Awaited<ReturnType<typeof loadTarget>>;
  try {
    loaded = await loadTarget(input.membershipId, input.organizationId);
  } catch {
    return result({
      ok: false,
      writes: 0,
      code: "table_absent",
      message: "La préparation d'autorisation n'est pas disponible. Aucune écriture n'a été faite.",
      status: 503,
    });
  }
  if (!loaded.ok) return loaded.failure;
  const portalRole = mapOrganizationMembershipRoleToAppRole(loaded.membership.role);
  const decision = decidePersonalPunchAuthorizationChange(
    {
      portalRole: portalRole === "employe" || portalRole === "direction" || portalRole === "admin" ? portalRole : null,
      membershipActive: loaded.membership.status === "active",
      fichePresent: Boolean(loaded.fiche),
      ficheActive: loaded.fiche?.actif === true,
      sameOrganization: loaded.fiche?.organization_id === loaded.membership.organization_id,
      companyCode: loaded.fiche?.primary_company ?? null,
    },
    input.action
  );
  if (!decision.ok || !loaded.fiche?.organization_company_id) {
    return result({ ok: false, writes: 0, code: decision.code, message: decision.message, status: 409 });
  }

  const lookup = await lookupHororaPersonalPunchGrants(loaded.membership.user_id);
  if (!lookup.ok) {
    return result({
      ok: false,
      writes: 0,
      code: lookup.reason,
      message:
        lookup.reason === "table_absent"
          ? "La table d'autorisation est préparée et n'est pas encore installée. Aucune écriture n'a été faite."
          : "L'autorisation n'a pas pu être lue. Aucune écriture n'a été faite.",
      status: 503,
      grantStatus: lookup.reason === "table_absent" ? "table_absent" : undefined,
    });
  }

  const scope = lookup.rows.filter(
    (row) =>
      row.organizationId === loaded.membership.organization_id &&
      row.organizationCompanyId === loaded.fiche?.organization_company_id &&
      row.companyCode === loaded.fiche?.primary_company
  );
  const active = scope.some((row) => row.status === "active" && !row.revokedAt);
  if (input.action === "grant" && active) {
    return result({
      ok: true,
      writes: 0,
      code: "grant_already_active",
      message: "L'autorisation de pointage personnel est déjà active. Le rôle n'a pas changé.",
      status: 200,
      grantStatus: "active",
    });
  }
  if (input.action === "revoke" && !active) {
    return result({
      ok: true,
      writes: 0,
      code: "grant_already_absent",
      message: "Aucune autorisation active à révoquer. Les refus déjà enregistrés restent en place.",
      status: 200,
      grantStatus: scope.some((row) => row.status === "revoked" || row.revokedAt) ? "revoked" : "absent",
    });
  }

  const recorded = await loaded.admin.rpc("horora_record_personal_punch_grant", {
    p_auth_user_id: loaded.membership.user_id,
    p_organization_id: loaded.membership.organization_id,
    p_organization_company_id: loaded.fiche.organization_company_id,
    p_company_code: loaded.fiche.primary_company,
    p_action: input.action,
    p_actor_auth_user_id: input.actorAuthUserId,
  });
  if (recorded.error || !recorded.data || typeof recorded.data !== "object") {
    const message = `${recorded.error?.message ?? ""} ${recorded.error?.details ?? ""}`.toLowerCase();
    const absent =
      isHororaPersonalPunchGrantTableAbsent(recorded.error) ||
      (message.includes("horora_record_personal_punch_grant") &&
        (message.includes("could not find") || message.includes("schema cache") || message.includes("does not exist")));
    return result({
      ok: false,
      writes: 0,
      code: absent ? "table_absent" : "grant_failed",
      message: absent
        ? "La table d'autorisation est préparée et n'est pas encore installée. Aucune écriture n'a été faite."
        : "L'autorisation n'a pas été enregistrée. Rechargez avant de réessayer.",
      status: 503,
      grantStatus: absent ? "table_absent" : undefined,
    });
  }
  const payload = recorded.data as { ok?: boolean; writes?: number; code?: string; grant_status?: string };
  const writes = payload.writes === 1 ? 1 : 0;
  const grantStatus =
    payload.grant_status === "active" || payload.grant_status === "revoked" || payload.grant_status === "absent"
      ? payload.grant_status
      : undefined;
  return result({
    ok: payload.ok === true,
    writes,
    code: typeof payload.code === "string" ? payload.code : "grant_failed",
    message:
      payload.code === "grant_revoked"
        ? "L'autorisation de pointage personnel est révoquée. Le refus reste dans l'historique et le rôle n'a pas changé."
        : payload.code === "grant_active"
          ? "L'autorisation de pointage personnel est active pour cette fiche. Le rôle n'a pas changé."
          : payload.code === "grant_already_active"
            ? "L'autorisation de pointage personnel est déjà active. Le rôle n'a pas changé."
            : "Aucune autorisation active à révoquer. Les refus déjà enregistrés restent en place.",
    status: payload.ok === true ? 200 : 409,
    grantStatus,
  });
}
