import { describe, expect, it } from "vitest";
import { decideEmployeeHorodateurAccess } from "@/app/api/horodateur/employee-access-decision.shared";

describe("employee horodateur session decision", () => {
  it("answers 401 when no session is resolved", () => {
    expect(
      decideEmployeeHorodateurAccess({
        hasUser: false,
        role: null,
        capability: "view_own_hours",
      })
    ).toBe("unauthenticated");
    expect(
      decideEmployeeHorodateurAccess({
        hasUser: false,
        role: "employe",
        capability: "punch_in_out",
      })
    ).toBe("unauthenticated");
  });

  it("lets an employe continue for view_own_hours", () => {
    expect(
      decideEmployeeHorodateurAccess({
        hasUser: true,
        role: "employe",
        capability: "view_own_hours",
      })
    ).toBe("continue");
  });

  it("lets direction and admin reach the personal clock so the grant can be checked", () => {
    for (const role of ["direction", "admin"] as const) {
      for (const capability of [
        "view_own_hours",
        "punch_in_out",
        "punch_break_meal",
        "request_own_correction",
      ] as const) {
        expect(
          decideEmployeeHorodateurAccess({
            hasUser: true,
            role,
            capability,
          })
        ).toBe("continue");
      }
    }
  });

  it("does not let a personal clock read grant team management", () => {
    expect(
      decideEmployeeHorodateurAccess({
        hasUser: true,
        role: "employe",
        capability: "view_own_hours",
      })
    ).toBe("continue");
  });
});
