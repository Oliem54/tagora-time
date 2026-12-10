import {
  hororaPortalRoleAllows,
  type HororaEmployeeTimeCapability,
} from "@/app/lib/auth/horora-role-model.shared";

export type EmployeeHorodateurAccessDecision =
  | "unauthenticated"
  | "forbidden"
  | "continue";

function isPersonalClockCapability(capability: HororaEmployeeTimeCapability) {
  return (
    capability === "punch_in_out" ||
    capability === "punch_break_meal" ||
    capability === "view_own_hours" ||
    capability === "request_own_correction"
  );
}

/**
 * A missing session is not a business refusal.
 * Employe keeps the existing role baseline.
 * Direction and admin may reach the personal clock only so the explicit
 * personal-punch grant can be evaluated. The role itself grants nothing.
 */
export function decideEmployeeHorodateurAccess(input: {
  hasUser: boolean;
  role: string | null | undefined;
  capability: HororaEmployeeTimeCapability;
}): EmployeeHorodateurAccessDecision {
  if (!input.hasUser) return "unauthenticated";

  const role = input.role;
  if (role === "employe") {
    const employeClockAllowed =
      hororaPortalRoleAllows(role, input.capability) &&
      (input.capability !== "punch_in_out" ||
        hororaPortalRoleAllows(role, "punch_break_meal"));
    return employeClockAllowed ? "continue" : "forbidden";
  }

  if (
    (role === "direction" || role === "admin") &&
    isPersonalClockCapability(input.capability)
  ) {
    return "continue";
  }

  if (role !== "employe") {
    return "forbidden";
  }

  return "forbidden";
}
