import {
  hororaPortalRoleAllows,
  type HororaEmployeeTimeCapability,
} from "@/app/lib/auth/horora-role-model.shared";

export type EmployeeHorodateurAccessDecision =
  | "unauthenticated"
  | "forbidden"
  | "continue";

/**
 * A missing session is not a business refusal.
 * Direction and admin keep view_own_hours denied.
 * An explicit direction personal-punch grant is evaluated later.
 */
export function decideEmployeeHorodateurAccess(input: {
  hasUser: boolean;
  role: string | null | undefined;
  capability: HororaEmployeeTimeCapability;
}): EmployeeHorodateurAccessDecision {
  if (!input.hasUser) return "unauthenticated";

  const role = input.role;
  const employeClockAllowed =
    role === "employe" &&
    hororaPortalRoleAllows(role, input.capability) &&
    (input.capability !== "punch_in_out" ||
      hororaPortalRoleAllows(role, "punch_break_meal"));
  const directionPersonalPunchCandidate =
    role === "direction" &&
    (input.capability === "punch_in_out" || input.capability === "punch_break_meal");

  if (
    (role !== "employe" && !directionPersonalPunchCandidate) ||
    (role === "employe" && !employeClockAllowed)
  ) {
    return "forbidden";
  }

  return "continue";
}
