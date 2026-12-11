import "server-only";

import { issuedPayrollBlocksScheduleCancellation } from "@/app/lib/effectifs-schedule-request.shared";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";

const CLOSED_PAYROLL_MESSAGE =
  "Cette demande tombe dans une période de paie clôturée. L'annulation est refusée et l'horaire prévu reste celui déjà approuvé.";

export async function scheduleCancellationPayrollRefusal(
  employeeId: number,
  dates: readonly string[]
): Promise<string | null> {
  if (dates.length === 0) return null;
  const admin = createAdminSupabaseClient();
  const fiche = await admin
    .from("chauffeurs")
    .select("organization_id, organization_company_id")
    .eq("id", employeeId)
    .maybeSingle();
  if (fiche.error) {
    return "La période de paie n'a pas pu être vérifiée. L'annulation est refusée.";
  }
  const organizationId = (fiche.data as { organization_id?: unknown } | null)?.organization_id;
  const companyId = (fiche.data as { organization_company_id?: unknown } | null)?.organization_company_id;
  if (typeof organizationId !== "string" || typeof companyId !== "string") {
    return null;
  }
  const reports = await admin
    .from("horodateur_payroll_reports")
    .select("period_start, period_end")
    .eq("organization_id", organizationId)
    .eq("organization_company_id", companyId)
    .eq("status", "issued");
  if (reports.error) {
    return "La période de paie n'a pas pu être vérifiée. L'annulation est refusée.";
  }
  const periods = (reports.data ?? []).flatMap((row) => {
    const start = (row as { period_start?: unknown }).period_start;
    const end = (row as { period_end?: unknown }).period_end;
    if (typeof start !== "string" || typeof end !== "string") return [];
    return [{ start: start.slice(0, 10), end: end.slice(0, 10) }];
  });
  return issuedPayrollBlocksScheduleCancellation(dates, periods) ? CLOSED_PAYROLL_MESSAGE : null;
}
