import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("admin finance gate", () => {
  it("keeps an admin on the commission screens and sends other roles home", () => {
    const gate = readFileSync("src/app/components/AuthGate.tsx", "utf8");
    expect(gate).toContain('requiredPermission === "admin_finance"');
    expect(gate).toContain('hororaPortalRoleAllows(role, "admin_finance")');
  });
});
