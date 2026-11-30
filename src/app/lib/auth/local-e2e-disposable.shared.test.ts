import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  localE2eCalculations,
  localE2eDayRows,
  localE2eOperationalObjective,
  localE2eVisibleCalculations,
  resetLocalE2eStore,
} from "@/app/lib/auth/local-e2e-disposable.shared";
import {
  LOCAL_E2E_COMPANY_NORD,
  LOCAL_E2E_DAY,
  resolveLocalE2eIdentity,
} from "@/app/lib/auth/horora-local-e2e-persona.shared";

const TODAY = "2026-11-29";

describe("isolated disposable exercise", () => {
  it("keeps a persona closed unless the local fixture gate is open", () => {
    expect(resolveLocalE2eIdentity({ fixtureEnabled: false, cookie: "admin" })).toBeNull();
    expect(resolveLocalE2eIdentity({ fixtureEnabled: true, cookie: null })).toBeNull();
    expect(resolveLocalE2eIdentity({ fixtureEnabled: true, cookie: "direction" })?.permissions).toEqual([
      "terrain",
      "livraisons",
      "commissions",
    ]);
    expect(
      resolveLocalE2eIdentity({ fixtureEnabled: true, cookie: "sans_livraison" })?.permissions
    ).not.toContain("livraisons");
  });

  it("calculates fixed, percentage and tier amounts with the existing engine", () => {
    const rows = localE2eCalculations(TODAY);
    const byId = new Map(rows.map((row) => [row.objective.id, row]));
    expect(byId.get("e2e-obj-fixe")?.entry.calculated_amount).toBe(150);
    expect(byId.get("e2e-obj-pourcentage")?.entry.calculated_amount).toBe(200);
    expect(byId.get("e2e-obj-unites")?.entry.calculated_amount).toBe(75);
    expect(byId.get("e2e-obj-fixe")?.objective.computed_status).toBe("achieved");
    expect(byId.get("e2e-obj-unites")?.objective.computed_status).toBe("partially_achieved");
    expect(byId.get("e2e-obj-unites")?.objective.achieved_sales_count).toBe(4);
    expect(byId.get("e2e-obj-pourcentage")?.objective.achieved_amount).toBe(2000);
  });

  it("hides the other company and strips money from the operational row", () => {
    const nord = localE2eVisibleCalculations([LOCAL_E2E_COMPANY_NORD], TODAY);
    expect(nord.map((row) => row.objective.id)).not.toContain("e2e-obj-sud");
    const operational = localE2eOperationalObjective(nord[0].objective);
    expect(operational).not.toHaveProperty("target_amount");
    expect(operational).not.toHaveProperty("achieved_amount");
    expect(operational).not.toHaveProperty("total_calculated_amount");
  });

  it("keeps the ungeocoded stop and drops the other company from the day", () => {
    resetLocalE2eStore();
    const rows = localE2eDayRows({
      date: LOCAL_E2E_DAY,
      mode: "livraison",
      companies: [LOCAL_E2E_COMPANY_NORD],
    });
    expect(rows.map((row) => row.ordre_arret)).toEqual([1, 2, 3]);
    expect(rows[1]?.latitude).toBeNull();
    expect(rows.map((row) => row.client)).not.toContain("Client Autre Entreprise");
  });

  it("names the commission breadcrumb from the page title", () => {
    const shell = readFileSync("src/app/components/horora/HororaAppShell.tsx", "utf8");
    expect(shell).toContain("const crumb = title ?? PAGE_CRUMB[active] ?? heading;");
  });
});
