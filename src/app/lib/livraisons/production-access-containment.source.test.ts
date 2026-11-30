import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("production access containment candidate", () => {
  const sql = readFileSync(
    "supabase/migrations/20261129180000_production_access_containment.sql",
    "utf8"
  );
  const executable = sql.replace(/--.*$/gm, "");
  const applyScript = readFileSync("scripts/security/apply-phase-a-containment.mjs", "utf8");

  it("removes the observed public policy and records only this migration", () => {
    expect(executable).toContain('drop policy if exists "allow all"');
    expect(executable).toContain("revoke all on table public.livraisons_planifiees from anon");
    expect(executable).toContain("revoke all on table public.livraisons_planifiees from authenticated");
    expect(executable).toContain('drop policy if exists "allow read 19jhn84_0"');
    expect(executable).toContain('drop policy if exists "allow upload 19jhn84_0"');
    expect(executable).toContain("20261129180000");
    expect(executable).not.toContain("horora_user_central_profiles");
    expect(executable).not.toContain("using (true)");
    expect(executable.toLowerCase()).not.toContain("truncate table");
  });

  it("refuses to apply any other migration", () => {
    expect(applyScript).toContain("20261129180000_production_access_containment.sql");
    expect(applyScript).toContain("20261128143000_horora_user_central_profiles.sql");
    expect(applyScript).toContain("20261129190000_delivery_company_user_central_rls.sql");
    expect(applyScript).not.toContain("db push");
  });
});
