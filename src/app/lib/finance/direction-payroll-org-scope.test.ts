import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(
    process.cwd(),
    "supabase/migrations/20261210223000_direction_payroll_operational_summary_org_scope.sql"
  ),
  "utf8"
);

const callerSql = readFileSync(
  join(
    process.cwd(),
    "supabase/migrations/20261211103000_direction_payroll_caller_predicate.sql"
  ),
  "utf8"
);

const historicalCompanySql = readFileSync(
  join(
    process.cwd(),
    "supabase/migrations/20261211213000_direction_payroll_historical_company.sql"
  ),
  "utf8"
);

describe("direction payroll organization scope", () => {
  it("keeps the caller inside one organization and hides amounts", () => {
    expect(sql).toContain("security_invoker = true");
    expect(sql).not.toContain("security_invoker = false");
    expect(sql).toContain("m.user_id = auth.uid()");
    expect(sql).toContain("m.organization_id = c.organization_id");
    expect(sql).toContain("btrim(tt.company_context) = btrim(oc.company_code)");
    expect(sql).toContain("m.role = 'direction'");
    expect(sql).toContain("has_app_permission('terrain')");
    expect(sql).toContain("payable_minutes::numeric / 60.0");
    expect(sql).not.toMatch(/total_salaire|total_benefice|total_margin|total_titan|total_billable/);
    expect(sql).toContain("NOT APPLIED");
    expect(sql).toContain("20261210220000_direction_payroll_operational_summary_only.sql");
  });

  it("runs the predicate as definer and the hour rows as the caller", () => {
    expect(callerSql).toContain("security definer");
    expect(callerSql).toContain("security_invoker = true");
    expect(callerSql).toContain("m.user_id = auth.uid()");
    expect(callerSql).toContain("m.organization_id = p_organization_id");
    expect(callerSql).toContain("btrim(p_company_context) = btrim(oc.company_code)");
    expect(callerSql).toContain("has_app_permission('terrain')");
    expect(callerSql).toContain("payable_minutes::numeric / 60.0");
    expect(callerSql).toContain("horora_caller_can_read_direction_payroll(");
    expect(callerSql).not.toMatch(/total_salaire|total_benefice|total_margin|total_titan|total_billable/);
    expect(callerSql).toContain("revoke all on table public.direction_payroll_operational_summary from authenticated");
    expect(callerSql).toContain("grant select on table public.direction_payroll_operational_summary to authenticated");
  });

  it("keeps a stored company visible after the employee changes company", () => {
    expect(historicalCompanySql).toContain("NOT APPLIED");
    expect(historicalCompanySql).not.toContain("create or replace view public.direction_payroll_operational_summary");
    expect(historicalCompanySql).not.toContain("create or replace view public.direction_company_hours_daily");
    expect(historicalCompanySql).toContain("m.user_id = auth.uid()");
    expect(historicalCompanySql).toContain("m.organization_id = p_organization_id");
    expect(historicalCompanySql).toContain("p_company_context is null");
    expect(historicalCompanySql).toContain("current_company.id = p_company_id");
    expect(historicalCompanySql).toContain("current_company.status = 'active'");
    expect(historicalCompanySql).toContain("p_company_context is not null");
    expect(historicalCompanySql).toContain("btrim(oc.company_code) = btrim(p_company_context)");
    expect(historicalCompanySql).toContain("has_app_permission('terrain')");
    expect(historicalCompanySql).not.toContain("oc.id = p_company_id");
    expect(historicalCompanySql).not.toContain("payable_minutes::numeric");
    expect(historicalCompanySql).toContain("revoke all on function public.horora_caller_can_read_direction_payroll(uuid, uuid, text) from anon");
    expect(historicalCompanySql).toContain("grant execute on function public.horora_caller_can_read_direction_payroll(uuid, uuid, text) to authenticated");
  });
});
