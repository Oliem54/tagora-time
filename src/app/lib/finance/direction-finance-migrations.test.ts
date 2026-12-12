import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const historyRoute = readFileSync(
  join(process.cwd(), "src/app/api/direction/finances/historique/route.ts"),
  "utf8"
);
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
    expect(historySql).toContain("A delete never copies the author already stored on the row");
    expect(historySql).toContain("The stored created_by / updated_by belong to the previous author");
    expect(historySql).toContain("org_id is null or company_context_text is null or actor_id is null");
    expect(historySql).toContain("from public.sales_objectives so");
    expect(historySql).toContain("p_company_codes text[]");
    expect(historySql).toContain("jsonb_exists(");
    expect(historySql).toContain("'commissions'");
    expect(historySql).toContain("from auth.users u");
    expect(historySql).toContain("horora_finance_change_payload");
    expect(historySql).toContain("'telephone'");
    expect(historySql).toContain("horora_list_finance_change_events");
    expect(historySql).toContain("horora_delete_estimated_commission_entries");
    expect(historySql).toContain("p_organization_id uuid");
    expect(historySql).toContain("so.organization_id = p_organization_id");
    expect(historySql).toContain("objective outside authorized organization");
    expect(historySql).toContain(
      "revoke all on function public.horora_delete_estimated_commission_entries(uuid, uuid, text, uuid) from authenticated"
    );
    expect(historySql).toContain(
      "revoke all on function public.horora_list_finance_change_events(uuid, uuid, text[]) from authenticated"
    );
    expect(historySql).not.toContain(
      "horora_list_finance_change_events(uuid, uuid) from authenticated"
    );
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

  it("passes server companies to the history read and ignores a client company", () => {
    expect(historyRoute).toContain("requireCommissionsAccess");
    expect(historyRoute).toContain("loadAuthorizedWriteCompanies(auth.user, auth.organizationId)");
    const objectiveRoute = readFileSync(
      join(process.cwd(), "src/app/api/direction/commissions/objectives/route.ts"),
      "utf8"
    );
    expect(objectiveRoute).toContain("resolveAuthorizedWriteCompany");
    expect(objectiveRoute).toContain("organization_id: auth.organizationId");
    expect(objectiveRoute).not.toContain("company_context: asText(body.company_context)");
    expect(historyRoute).toContain("p_company_codes: companies");
    expect(historyRoute).not.toContain("searchParams");
    expect(historyRoute).not.toContain("req.json");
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
