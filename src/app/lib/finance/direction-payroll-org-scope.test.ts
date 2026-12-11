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
});
