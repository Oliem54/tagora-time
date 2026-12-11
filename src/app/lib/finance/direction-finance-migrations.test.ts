import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const historySql = readFileSync(
  join(process.cwd(), "supabase/migrations/20261211130000_horora_finance_change_events.sql"),
  "utf8"
);
const companySql = readFileSync(
  join(process.cwd(), "supabase/migrations/20261211131000_direction_company_hours_daily.sql"),
  "utf8"
);

describe("finance migrations prepared and not applied", () => {
  it("records future commission changes without inventing a past", () => {
    expect(historySql).toContain("NOT APPLIED");
    expect(historySql).toContain("No backfill");
    expect(historySql).toContain("horora_finance_change_events is append-only");
    expect(historySql).toContain("before_row is null and after_row is not null");
    expect(historySql).toContain("to_jsonb(old)");
    expect(historySql).toContain("to_jsonb(new)");
    expect(historySql).not.toContain("insert into public.sales_objectives");
    expect(historySql).not.toContain("insert into public.commission_entries");
    expect(historySql).toContain("force row level security");
    expect(historySql).toContain("revoke all on table public.horora_finance_change_events from authenticated");
  });

  it("splits daily direction hours by company without a new formula", () => {
    expect(companySql).toContain("NOT APPLIED");
    expect(companySql).toContain("direction_company_hours_daily");
    expect(companySql).toContain("tt.company_context");
    expect(companySql).toContain("tt.duree_heures");
    expect(companySql).toContain("horora_caller_can_read_direction_payroll(");
    expect(companySql).toContain("security_invoker = true");
    expect(companySql).not.toContain("payable_minutes");
    expect(companySql).not.toMatch(/total_salaire|total_benefice|total_titan/);
    expect(companySql).not.toContain("create or replace view public.direction_payroll_operational_summary");
  });
});
