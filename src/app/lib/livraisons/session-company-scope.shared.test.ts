import { describe, expect, it } from "vitest";
import {
  browserCompanyIsRejected,
  deliveryCompanyDenied,
  recordedCompanyCodes,
} from "@/app/lib/livraisons/session-company-scope.shared";

describe("session company scope", () => {
  it("rejects another company when the session already lists one", () => {
    const companies = recordedCompanyCodes(["oliem_solutions"]);
    expect(deliveryCompanyDenied("titan_produits_industriels", companies)).toBe(true);
    expect(deliveryCompanyDenied("oliem_solutions", companies)).toBe(false);
    expect(browserCompanyIsRejected("titan_produits_industriels", companies)).toBe(true);
  });

  it("does not treat a browser company as a grant when the session has no company", () => {
    expect(browserCompanyIsRejected("titan_produits_industriels", [])).toBe(true);
    expect(deliveryCompanyDenied("oliem_solutions", [])).toBe(false);
  });
});
