import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  ACHIEVED_AMOUNT_LABEL,
  ACHIEVED_UNITS_LABEL,
} from "@/app/lib/commissions/commissions.shared";

function source(path: string) {
  return readFileSync(path, "utf8");
}

describe("commission book labels", () => {
  it("uses Montant réalisé for money and Unités réalisées for the sales count", () => {
    expect(ACHIEVED_AMOUNT_LABEL).toBe("Montant réalisé");
    expect(ACHIEVED_UNITS_LABEL).toBe("Unités réalisées");

    const admin = source("src/app/admin/commissions/AdminCommissionsPageClient.tsx");
    const direction = source("src/app/direction/commissions/livres/[chauffeurId]/page.tsx");
    const employee = source("src/app/employe/mon-livre/page.tsx");

    for (const file of [admin, direction, employee]) {
      expect(file).not.toContain("Realise");
      expect(file).not.toContain("Nombre de ventes");
    }

    expect(admin).toContain("ACHIEVED_AMOUNT_LABEL");
    expect(admin).toContain("ACHIEVED_UNITS_LABEL");
    expect(admin).toContain("Montant calculé");

    expect(direction).toContain("ACHIEVED_UNITS_LABEL");
    expect(direction).toContain("Montants masqués");
    expect(direction).toContain("Suivi operationnel");
    expect(direction).toContain("Reserve admin");
    expect(direction).not.toContain("achieved_amount");
    expect(direction).not.toContain("formatCad");

    expect(employee).toContain("ACHIEVED_AMOUNT_LABEL");
    expect(employee).toContain("ACHIEVED_UNITS_LABEL");
    expect(employee).not.toContain("Base ventes");
  });
});
