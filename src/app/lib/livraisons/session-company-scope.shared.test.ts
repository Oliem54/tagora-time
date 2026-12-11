import { describe, expect, it } from "vitest";
import {
  browserCompanyIsRejected,
  deliveryCompanyDenied,
  recordedCompanyCodes,
  resolveAuthorizedWriteCompany,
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

  it("presets the only authorized company and refuses every other choice", () => {
    expect(resolveAuthorizedWriteCompany(["oliem_solutions"], "")).toEqual({
      ok: true,
      company: "oliem_solutions",
    });
    expect(resolveAuthorizedWriteCompany(["oliem_solutions"], "titan_produits_industriels")).toEqual({
      ok: false,
      status: 403,
      error: "Entreprise non autorisée.",
    });
    expect(resolveAuthorizedWriteCompany([], "oliem_solutions")).toEqual({
      ok: false,
      status: 403,
      error: "Aucune entreprise autorisée.",
    });
    const missingChoice = resolveAuthorizedWriteCompany(
      ["oliem_solutions", "titan_produits_industriels"],
      ""
    );
    expect(missingChoice.ok).toBe(false);
    if (!missingChoice.ok) expect(missingChoice.status).toBe(409);
    expect(
      resolveAuthorizedWriteCompany(
        ["oliem_solutions", "titan_produits_industriels"],
        "titan_produits_industriels"
      )
    ).toEqual({ ok: true, company: "titan_produits_industriels" });
    const foreign = resolveAuthorizedWriteCompany(
      ["oliem_solutions", "titan_produits_industriels"],
      "autre_entreprise"
    );
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.status).toBe(403);
  });
});
