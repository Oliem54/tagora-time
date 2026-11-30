import "server-only";

import type { User } from "@supabase/supabase-js";
import { buildUserCompanyAccess } from "@/app/lib/account-requests.shared";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";
import {
  deliveryCompanyDenied,
  recordedCompanyCodes,
} from "@/app/lib/livraisons/session-company-scope.shared";

export function recordedCompaniesForUser(user: User | null | undefined) {
  if (!user) return [];
  return recordedCompanyCodes(buildUserCompanyAccess(user).allowedCompanies);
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
