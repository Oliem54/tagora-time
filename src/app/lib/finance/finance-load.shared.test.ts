import { describe, expect, it } from "vitest";

import {
  financeDataUnavailable,
  PAYROLL_CUMULATIVE_NOTICE,
  PAYROLL_RANGE_EMPTY,
  PAYROLL_SESSION_UNREAD,
} from "@/app/lib/finance/finance-load.shared";

describe("finance load", () => {
  it("does not turn a missing payroll view into a zero", () => {
    const message = financeDataUnavailable(
      "Could not find the table 'public.payroll_company_summary' in the schema cache"
    );
    expect(message).toContain("n'est pas disponible");
    expect(message).not.toContain("0");
    expect(message).not.toContain("payroll_company_summary");
  });

  it("does not describe cumulative payroll as a recomputed period", () => {
    expect(PAYROLL_CUMULATIVE_NOTICE).toContain("ne sont pas recalculés");
    expect(PAYROLL_RANGE_EMPTY).not.toMatch(/0[,.]00|aucune heure/i);
    expect(PAYROLL_SESSION_UNREAD).not.toMatch(/0[,.]00/);
    expect(financeDataUnavailable(PAYROLL_SESSION_UNREAD)).toBe(PAYROLL_SESSION_UNREAD);
  });
});
