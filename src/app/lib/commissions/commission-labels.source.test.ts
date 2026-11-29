import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function source(path: string) {
  return readFileSync(path, "utf8");
}

describe("commission book labels", () => {
  it("names financial amounts Montant réalisé and keeps sales counts as ventes", () => {
    const admin = source("src/app/admin/commissions/AdminCommissionsPageClient.tsx");
    const direction = source("src/app/direction/commissions/livres/[chauffeurId]/page.tsx");
    const employee = source("src/app/employe/mon-livre/page.tsx");

    for (const file of [admin, direction, employee]) {
      expect(file).not.toContain("Unités réalisées");
      expect(file).not.toContain("Realise");
    }

    expect(admin).toContain("Montant réalisé");
    expect(admin).toContain("Nombre de ventes");
    expect(admin).toContain("Saisir le montant réalisé");
    expect(admin).toContain("Saisir le nombre de ventes");
    expect(admin).toContain("Montant calculé");

    expect(direction).toContain("Réalisé");
    expect(direction).toContain("ventes");
    expect(direction).toContain("Montants masqués");
    expect(direction).toContain("Suivi operationnel");
    expect(direction).toContain("Reserve admin");
    expect(direction).not.toContain("achieved_amount");

    expect(employee).toContain("Montant réalisé");
    expect(employee).toContain("Nombre de ventes");
    expect(employee).not.toContain("Base ventes");
  });
});
