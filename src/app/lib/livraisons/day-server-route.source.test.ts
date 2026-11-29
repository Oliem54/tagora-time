import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("delivery day stays on the server", () => {
  const view = readFileSync("src/app/components/livraisons/DayOperationsView.tsx", "utf8");

  it("loads stops through the session route and keeps company order", () => {
    expect(view).toContain("/api/livraisons/session-rows");
    expect(view).toContain("selectActiveCompanyDayStops");
    expect(view).not.toContain('from("livraisons_planifiees")');
    expect(view).not.toContain('from("operation_proofs")');
    expect(view).not.toContain("photos-dossiers");
  });
});
