import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AUTO_MISSING_EXPECTED_PUNCH_MARKER_PREFIX,
  MISSING_EXPECTED_PUNCH_PRIORITY_REASON_LABEL,
  MISSING_EXPECTED_PUNCH_REASON_LABEL,
} from "@/app/lib/horodateur-expected-punch-missing.shared";
import {
  computeShiftPayableMinutes,
  resolveApprovedExceptionPayableMinutes,
} from "@/app/lib/horodateur-v1/shift-payable.shared";

const MIGRATION_NAME =
  "20261207210000_recompute_horodateur_shift_ignore_auto_missing_detection_delay.sql";

const sql = readFileSync(
  join(process.cwd(), "supabase", "migrations", MIGRATION_NAME),
  "utf8"
);

function floorMinutes(startIso: string, endIso: string) {
  return Math.floor((Date.parse(endIso) - Date.parse(startIso)) / 60000);
}

describe("SQL recompute ignores the automatic meal detection delay", () => {
  it("replaces only the payable exception rule and leaves existing rows untouched", () => {
    expect(sql).toContain(
      "create or replace function public.recompute_horodateur_shift(p_employee_id bigint, p_work_date date)"
    );
    expect(sql).toContain(MISSING_EXPECTED_PUNCH_REASON_LABEL);
    expect(sql).toContain(MISSING_EXPECTED_PUNCH_PRIORITY_REASON_LABEL);
    expect(sql).toContain(AUTO_MISSING_EXPECTED_PUNCH_MARKER_PREFIX);
    expect(sql).toContain("when x.approved_minutes is not null then greatest(0, x.approved_minutes)");
    expect(sql).not.toContain("coalesce(x.approved_minutes, x.impact_minutes, 0)");
    expect(sql).toContain("coalesce(x.impact_minutes, 0)");
    expect(sql).toContain("ex.approved_exception_minutes");
    expect(sql).toContain("- s.unpaid_lunch_minutes");
    expect(sql).toContain("when o.kind = 'start' and d.balance = 0 then 1");
    expect(sql).not.toContain("perform public.recompute_horodateur_shift");
    expect(sql).not.toMatch(/\bupdate\s+public\.horodateur_events\b/i);
    expect(sql).not.toMatch(/\bupdate\s+public\.horodateur_exceptions\b/i);
    expect(sql).not.toContain("create trigger");
    expect(sql).toContain(
      "20261004210000_recompute_horodateur_shift_reject_nested_pause.sql"
    );
  });

  it("keeps Vincent at 384 payable minutes and Patrick at 331", () => {
    const closedSpan = floorMinutes(
      "2026-12-07T12:05:23.852Z",
      "2026-12-07T19:00:00.000Z"
    );
    const lunch = floorMinutes(
      "2026-12-07T17:00:00.000Z",
      "2026-12-07T17:30:00.000Z"
    );
    const dinnerStart = resolveApprovedExceptionPayableMinutes({
      status: "approuve",
      reason_label: MISSING_EXPECTED_PUNCH_REASON_LABEL,
      details: `${AUTO_MISSING_EXPECTED_PUNCH_MARKER_PREFIX}dinner_debut:2026-12-07`,
      impact_minutes: 10,
      approved_minutes: null,
    });
    const dinnerEnd = resolveApprovedExceptionPayableMinutes({
      status: "approuve",
      reason_label: MISSING_EXPECTED_PUNCH_REASON_LABEL,
      details: `${AUTO_MISSING_EXPECTED_PUNCH_MARKER_PREFIX}dinner_fin:2026-12-07`,
      impact_minutes: 10,
      approved_minutes: null,
    });
    const worked = closedSpan - lunch;

    expect(closedSpan).toBe(414);
    expect(lunch).toBe(30);
    expect(worked).toBe(384);
    expect(dinnerStart + dinnerEnd).toBe(0);
    expect(
      computeShiftPayableMinutes({
        workedMinutes: worked,
        unpaidBreakMinutes: 0,
        unpaidLunchMinutes: lunch,
        approvedExceptionMinutes: dinnerStart + dinnerEnd,
      })
    ).toBe(384);
    expect(
      computeShiftPayableMinutes({
        workedMinutes: 331,
        unpaidBreakMinutes: 0,
        unpaidLunchMinutes: 0,
        approvedExceptionMinutes: 0,
      })
    ).toBe(331);
  });

  it("preserves explicit grants and non-automatic exception impact", () => {
    expect(
      resolveApprovedExceptionPayableMinutes({
        status: "approuve",
        reason_label: MISSING_EXPECTED_PUNCH_REASON_LABEL,
        details: `${AUTO_MISSING_EXPECTED_PUNCH_MARKER_PREFIX}dinner_debut:2026-12-07`,
        impact_minutes: 10,
        approved_minutes: 15,
      })
    ).toBe(15);
    expect(
      resolveApprovedExceptionPayableMinutes({
        status: "approuve",
        reason_label: "Ajustement",
        details: null,
        impact_minutes: 20,
        approved_minutes: null,
      })
    ).toBe(20);
    expect(
      resolveApprovedExceptionPayableMinutes({
        status: "modifie",
        reason_label: "Ajustement modifié",
        details: null,
        impact_minutes: 20,
        approved_minutes: 12,
      })
    ).toBe(12);
    expect(
      resolveApprovedExceptionPayableMinutes({
        status: "en_attente",
        reason_label: MISSING_EXPECTED_PUNCH_REASON_LABEL,
        details: `${AUTO_MISSING_EXPECTED_PUNCH_MARKER_PREFIX}quart_fin:2026-12-07`,
        impact_minutes: 10,
        approved_minutes: null,
      })
    ).toBe(0);
    expect(
      resolveApprovedExceptionPayableMinutes({
        status: "approuve",
        reason_label: MISSING_EXPECTED_PUNCH_PRIORITY_REASON_LABEL,
        details: null,
        impact_minutes: 15,
        approved_minutes: null,
      })
    ).toBe(0);
  });
});
