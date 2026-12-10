import { describe, expect, it } from "vitest";

import { financeDataUnavailable } from "@/app/lib/finance/finance-load.shared";

describe("finance load", () => {
  it("does not turn a missing payroll view into a zero", () => {
    const message = financeDataUnavailable(
      "Could not find the table 'public.payroll_company_summary' in the schema cache"
    );
    expect(message).toContain("n'est pas disponible");
    expect(message).not.toContain("0");
    expect(message).not.toContain("payroll_company_summary");
  });
});
