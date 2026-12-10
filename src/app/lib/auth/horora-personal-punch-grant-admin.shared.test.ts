import { describe, expect, it } from "vitest";
import {
  applyPersonalPunchMemory,
  decidePersonalPunchAuthorizationChange,
} from "@/app/lib/auth/horora-personal-punch-grant-admin.shared";

const linked = {
  portalRole: "direction" as const,
  membershipActive: true,
  fichePresent: true,
  ficheActive: true,
  sameOrganization: true,
  companyCode: "titan_produits_industriels",
};

describe("personal punch authorization in User Central", () => {
  it("leaves the employee baseline untouched", () => {
    const decision = decidePersonalPunchAuthorizationChange(
      { ...linked, portalRole: "employe" },
      "grant"
    );
    expect(decision).toMatchObject({ ok: false, writes: 0, code: "employee_role_baseline" });
  });

  it("allows a direction or admin grant only with a linked active fiche", () => {
    expect(decidePersonalPunchAuthorizationChange(linked, "grant").ok).toBe(true);
    expect(
      decidePersonalPunchAuthorizationChange({ ...linked, portalRole: "admin" }, "revoke").ok
    ).toBe(true);
    expect(
      decidePersonalPunchAuthorizationChange({ ...linked, fichePresent: false }, "grant").code
    ).toBe("fiche_missing");
    expect(
      decidePersonalPunchAuthorizationChange({ ...linked, companyCode: "all" }, "grant").code
    ).toBe("company_missing");
  });

  it("keeps a revocation after reload and does not duplicate an active grant", () => {
    const granted = applyPersonalPunchMemory(null, "grant");
    const reloaded = applyPersonalPunchMemory(granted.current, "grant");
    const revoked = applyPersonalPunchMemory(reloaded.current, "revoke");
    const afterReload = applyPersonalPunchMemory(revoked.current, "revoke");
    expect(reloaded).toMatchObject({ writes: 0, grantStatus: "active" });
    expect(revoked.current).toMatchObject({ status: "revoked", history: ["granted", "revoked"] });
    expect(afterReload.grantStatus).toBe("revoked");
    expect(afterReload.writes).toBe(0);
  });

  it("does not describe a role change", () => {
    const decision = decidePersonalPunchAuthorizationChange(linked, "grant");
    expect(decision.message.toLowerCase()).not.toContain("devient employé");
  });
});
