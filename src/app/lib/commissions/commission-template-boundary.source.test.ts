import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("commission template boundary", () => {
  it("keeps pay-plan SQL and communication templates outside the commission books", () => {
    expect(existsSync("supabase/migrations/20260803160200_generic_pay_plan_templates.sql")).toBe(
      true
    );
    expect(existsSync("src/app/lib/communication-templates.shared.ts")).toBe(true);

    const books = [
      "src/app/admin/commissions/AdminCommissionsPageClient.tsx",
      "src/app/direction/commissions/livres/[chauffeurId]/page.tsx",
      "src/app/employe/mon-livre/page.tsx",
      "src/app/lib/commissions/commissions.shared.ts",
      "src/app/lib/commissions/calculate.server.ts",
    ];

    for (const path of books) {
      const text = readFileSync(path, "utf8");
      expect(text).not.toContain("pay_plan_templates");
      expect(text).not.toContain("communication-templates");
    }
  });
});
