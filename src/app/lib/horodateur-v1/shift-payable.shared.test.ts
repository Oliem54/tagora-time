import { describe, expect, it } from "vitest";
import { formatAutoMissingExpectedPunchDetails } from "@/app/lib/horodateur-expected-punch-missing.shared";
import { diffMinutes } from "@/app/lib/horodateur-v1/rules";
import {
  computeShiftPayableMinutes,
  officialElapsedMinutes,
  resolveApprovedExceptionPayableMinutes,
} from "@/app/lib/horodateur-v1/shift-payable.shared";

describe("resolveApprovedExceptionPayableMinutes", () => {
  it("does not pay the detection delay of an approved automatic meal exception", () => {
    expect(
      resolveApprovedExceptionPayableMinutes({
        status: "approuve",
        reason_label: "Punch attendu manquant",
        details: formatAutoMissingExpectedPunchDetails({
          eventType: "dinner_debut",
          workDate: "2026-12-07",
          scheduledLabel: "12:00",
        }),
        impact_minutes: 10,
        approved_minutes: null,
      })
    ).toBe(0);
  });

  it("keeps an explicit approved minute grant on an automatic missing punch", () => {
    expect(
      resolveApprovedExceptionPayableMinutes({
        status: "approuve",
        reason_label: "Punch attendu manquant",
        details: formatAutoMissingExpectedPunchDetails({
          eventType: "dinner_fin",
          workDate: "2026-12-07",
          scheduledLabel: "12:30",
        }),
        impact_minutes: 10,
        approved_minutes: 10,
      })
    ).toBe(10);
  });

  it("still adds the impact of a non-automatic approved exception", () => {
    expect(
      resolveApprovedExceptionPayableMinutes({
        status: "approuve",
        reason_label: "Ajustement",
        details: null,
        impact_minutes: 20,
        approved_minutes: null,
      })
    ).toBe(20);
  });

  it("leaves a pending automatic exception out of payable minutes", () => {
    expect(
      resolveApprovedExceptionPayableMinutes({
        status: "en_attente",
        reason_label: "Punch attendu manquant",
        details: formatAutoMissingExpectedPunchDetails({
          eventType: "quart_fin",
          workDate: "2026-12-07",
          scheduledLabel: "15:30",
        }),
        impact_minutes: 10,
        approved_minutes: null,
      })
    ).toBe(0);
  });
});

describe("officialElapsedMinutes", () => {
  it("truncates Vincent's partial minute while the display helper still rounds it", () => {
    const start = "2026-12-07T12:05:23.852Z";
    const mealStart = "2026-12-07T17:00:00.000Z";
    const exit = "2026-12-07T19:00:00.000Z";

    expect(officialElapsedMinutes(start, exit)).toBe(414);
    expect(officialElapsedMinutes(mealStart, "2026-12-07T17:30:00.000Z")).toBe(30);
    expect(diffMinutes(start, mealStart)).toBe(295);
    expect(officialElapsedMinutes(start, mealStart)).toBe(294);
  });
});

describe("computeShiftPayableMinutes", () => {
  it("does not subtract unpaid lunch a second time", () => {
    expect(
      computeShiftPayableMinutes({
        workedMinutes: 384,
        unpaidBreakMinutes: 0,
        unpaidLunchMinutes: 30,
        approvedExceptionMinutes: 0,
      })
    ).toBe(384);
  });
});
