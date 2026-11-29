import { describe, expect, it } from "vitest";

import {
  canUseNamedOriginFallback,
  classifyDeliveryCompanyScope,
  gpsBaseLookupOr,
  plannedDeliveryCompanies,
  selectActiveCompanyDayStops,
} from "@/app/lib/livraisons/day-company-scope.shared";

describe("delivery day company scope", () => {
  it("keeps a single active company and does not invent another", () => {
    expect(plannedDeliveryCompanies([" titan_produits_industriels ", "titan_produits_industriels"])).toEqual([
      "titan_produits_industriels",
    ]);
    expect(gpsBaseLookupOr(["titan_produits_industriels"])).toBe(
      "company_context.eq.titan_produits_industriels,type_base.eq.bureau,type_base.eq.siege"
    );
    expect(canUseNamedOriginFallback(["titan_produits_industriels"])).toBe(false);
  });

  it("keeps the existing depot fallback only when no company is known or Oliem is allowed", () => {
    expect(canUseNamedOriginFallback([])).toBe(true);
    expect(canUseNamedOriginFallback(["oliem_solutions"])).toBe(true);
  });

  it("keeps an ungeocoded stop of the active company and hides other companies", () => {
    const legacy = {
      id: 3,
      company_context: null,
      ordre_arret: 1,
      latitude: null,
      longitude: null,
    };
    const titan = {
      id: 8,
      company_context: "titan_produits_industriels",
      ordre_arret: 2,
      latitude: null,
      longitude: null,
    };
    const oliem = {
      id: 2,
      company_context: "oliem_solutions",
      ordre_arret: 4,
      latitude: null,
      longitude: null,
    };
    const oliemFirst = {
      id: 1,
      company_context: "oliem_solutions",
      ordre_arret: 1,
      latitude: 46.8,
      longitude: -71.2,
    };
    const before = JSON.stringify([legacy, titan, oliem, oliemFirst]);

    expect(classifyDeliveryCompanyScope(null, ["oliem_solutions"])).toBe("unscoped");
    expect(classifyDeliveryCompanyScope("titan_produits_industriels", ["oliem_solutions"])).toBe(
      "other_company"
    );
    expect(classifyDeliveryCompanyScope("oliem_solutions", ["oliem_solutions"])).toBe(
      "active_company"
    );

    const visible = selectActiveCompanyDayStops(
      [legacy, titan, oliem, oliemFirst],
      ["oliem_solutions"]
    );
    expect(visible.map((stop) => stop.id)).toEqual([1, 2]);
    expect(visible.every((stop) => stop.company_context === "oliem_solutions")).toBe(true);
    expect(JSON.stringify([legacy, titan, oliem, oliemFirst])).toBe(before);
    expect(legacy.company_context).toBeNull();
  });
});
