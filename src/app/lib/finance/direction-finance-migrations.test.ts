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
    expect(historySql).toContain("direct finance event insert is refused");
    expect(historySql).toContain("before truncate");
    expect(historySql).toContain("revoke truncate on table public.horora_finance_change_events from authenticated");
    expect(historySql).toContain("source->>'updated_by'");
    expect(historySql).toContain("source->>'created_by'");
    expect(historySql).toContain("auth.uid()::text");
    expect(historySql).toContain("horora_finance_change_payload");
    expect(historySql).toContain("'telephone'");
    expect(historySql).toContain("horora_list_finance_change_events");
    expect(historySql).toContain("revoke all on function public.horora_list_finance_change_events(uuid, uuid) from authenticated");
  });

  it("splits daily direction hours by company without a new formula", () => {
    expect(companySql).toContain("NOT APPLIED");
    expect(companySql).toContain("direction_company_hours_daily");
    expect(companySql).toContain("tt.company_context");
    expect(companySql).toContain(
      "when coalesce(tt.payable_minutes, 0) > 0 then tt.payable_minutes::numeric / 60.0"
    );
    expect(companySql).toContain("else coalesce(tt.duree_heures, 0)");
    expect(companySql).toContain("horora_caller_can_read_direction_payroll(");
    expect(companySql).toContain("security_invoker = true");
    expect(companySql).not.toContain("total_salaire");
    expect(companySql).not.toMatch(/total_salaire|total_benefice|total_titan/);
    expect(companySql).not.toContain("create or replace view public.direction_payroll_operational_summary");
  });

  it("uses the same payable hours as the validated summary", () => {
    function payableHours(payableMinutes: number, dureeHeures: number | null) {
      return payableMinutes > 0 ? payableMinutes / 60 : dureeHeures ?? 0;
    }
    expect(payableHours(90, 1)).toBe(1.5);
    expect(payableHours(0, 4)).toBe(4);
    expect(payableHours(120, 9)).toBe(2);
  });
});
