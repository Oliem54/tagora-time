import "server-only";

import type { User } from "@supabase/supabase-js";
import { buildUserCompanyAccess } from "@/app/lib/account-requests.shared";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";
import {
  deliveryCompanyDenied,
  recordedCompanyCodes,
} from "@/app/lib/livraisons/session-company-scope.shared";

const OPERATING_COMPANIES = new Set(["oliem_solutions", "titan_produits_industriels"]);

export function recordedCompaniesForUser(user: User | null | undefined) {
  if (!user) return [];
  return recordedCompanyCodes(buildUserCompanyAccess(user).allowedCompanies);
}

export async function loadAuthorizedWriteCompanies(
  user: User | null | undefined,
  organizationId: string | null | undefined
) {
  const fromSession = recordedCompaniesForUser(user).filter((company) =>
    OPERATING_COMPANIES.has(company)
  );
  if (fromSession.length > 0 || !organizationId) return fromSession;
  const admin = createAdminSupabaseClient();
  const rows = await admin
    .from("organization_companies")
    .select("company_code")
    .eq("organization_id", organizationId)
    .eq("status", "active");
  if (rows.error || !rows.data) return [];
  return recordedCompanyCodes(
    rows.data.map((row) =>
      typeof (row as { company_code?: unknown }).company_code === "string"
        ? (row as { company_code: string }).company_code
        : ""
    )
  ).filter((company) => OPERATING_COMPANIES.has(company));
}

export async function deliveryIdDenied(
  supabase: ReturnType<typeof createAdminSupabaseClient>,
  id: number,
  companies: readonly string[]
) {
  if (companies.length === 0) return false;
  const row = await supabase
    .from("livraisons_planifiees")
    .select("company_context")
    .eq("id", id)
    .maybeSingle<{ company_context: string | null }>();
  if (row.error || !row.data) return true;
  return deliveryCompanyDenied(row.data.company_context, companies);
}
