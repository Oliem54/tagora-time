import "server-only";

import {
  isHororaPersonalPunchGrantTableAbsent,
  type HororaPersonalPunchGrantRecord,
} from "@/app/lib/auth/horora-personal-punch-grant.shared";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";

type GrantTableRow = {
  auth_user_id: string | null;
  organization_id: string | null;
  organization_company_id: string | null;
  company_code: string | null;
  capabilities: string[] | null;
  status: string | null;
  expires_at: string | null;
  revoked_at: string | null;
};

function mapRow(row: GrantTableRow): HororaPersonalPunchGrantRecord {
  return {
    authUserId: row.auth_user_id,
    organizationId: row.organization_id,
    organizationCompanyId: row.organization_company_id,
    companyCode: row.company_code,
    capabilities: row.capabilities,
    status: row.status,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
  };
}

export async function lookupHororaPersonalPunchGrants(
  authUserId: string
): Promise<
  | { ok: true; rows: HororaPersonalPunchGrantRecord[] }
  | { ok: false; reason: "table_absent" | "lookup_failed" }
> {
  try {
    const admin = createAdminSupabaseClient();
    const { data, error } = await admin
      .from("horora_personal_punch_grants")
      .select(
        "auth_user_id, organization_id, organization_company_id, company_code, capabilities, status, expires_at, revoked_at"
      )
      .eq("auth_user_id", authUserId);
    if (error) {
      return {
        ok: false,
        reason: isHororaPersonalPunchGrantTableAbsent(error)
          ? "table_absent"
          : "lookup_failed",
      };
    }
    return {
      ok: true,
      rows: (data ?? []).map((row) => mapRow(row as GrantTableRow)),
    };
  } catch {
    return { ok: false, reason: "table_absent" };
  }
}
