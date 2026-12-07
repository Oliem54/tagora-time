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

  it("keeps direction and admin off view_own_hours", () => {
    expect(
      decideEmployeeHorodateurAccess({
        hasUser: true,
        role: "direction",
        capability: "view_own_hours",
      })
    ).toBe("forbidden");
    expect(
      decideEmployeeHorodateurAccess({
        hasUser: true,
        role: "admin",
        capability: "view_own_hours",
      })
    ).toBe("forbidden");
  });

  it("does not turn a direction hours read into a personal punch", () => {
    expect(
      decideEmployeeHorodateurAccess({
        hasUser: true,
        role: "direction",
        capability: "punch_in_out",
      })
    ).toBe("continue");
    expect(
      decideEmployeeHorodateurAccess({
        hasUser: true,
        role: "admin",
        capability: "punch_in_out",
      })
    ).toBe("forbidden");
  });
});
