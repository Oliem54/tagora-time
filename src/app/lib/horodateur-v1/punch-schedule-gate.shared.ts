import { getLocalWorkDate, isValidScheduledWorkDayForEmployee } from "./rules";
import { getHabitualHorodateurDaySlice } from "./horodateur-alert-schedule.shared";
import type { HorodateurPhase1EmployeeProfile } from "./types";

/**
 * Décision d'entrée partagée par le bouton et l'API.
 *
 * Une grille hebdomadaire présente est la source du jour. Une grille sans
 * journée active n'autorise aucun pointage. Les champs permanents ne servent
 * que lorsqu'aucune grille n'est enregistrée. Une exception approuvée reste
 * prioritaire sur les deux.
 */
export type PunchEffectiveSchedule =
  | { kind: "habitual" }
  | { kind: "off" }
  | { kind: "work"; start: string; end: string };

export type PunchInDayAuthorization =
  | {
      authorized: true;
      employeeForWindow: HorodateurPhase1EmployeeProfile;
    }
  | {
      authorized: false;
      code: "approved_schedule_day_off" | "schedule_day_not_authorized";
    };

function withScheduleWindow(
  employee: HorodateurPhase1EmployeeProfile,
  start: string,
  end: string
): HorodateurPhase1EmployeeProfile {
  return {
    ...employee,
    scheduleStart: start,
    scheduleEnd: end,
    scheduledWorkDays: null,
  };
}

export function evaluatePunchInDayAuthorization(options: {
  employee: HorodateurPhase1EmployeeProfile;
  occurredAtIso: string;
  effectiveSchedule?: PunchEffectiveSchedule;
}): PunchInDayAuthorization {
  const effectiveSchedule = options.effectiveSchedule ?? { kind: "habitual" as const };

  if (effectiveSchedule.kind === "off") {
    return { authorized: false, code: "approved_schedule_day_off" };
  }

  if (effectiveSchedule.kind === "work") {
    return {
      authorized: true,
      employeeForWindow: withScheduleWindow(
        options.employee,
        effectiveSchedule.start,
        effectiveSchedule.end
      ),
    };
  }

  if (options.employee.weeklyScheduleConfig) {
    const workDate = getLocalWorkDate(options.occurredAtIso);
    const slice = getHabitualHorodateurDaySlice(options.employee, workDate);
    if (!slice.active || !slice.start || !slice.end || slice.end <= slice.start) {
      return { authorized: false, code: "schedule_day_not_authorized" };
    }
    return {
      authorized: true,
      employeeForWindow: withScheduleWindow(options.employee, slice.start, slice.end),
    };
  }

  if (
    options.employee.scheduleStart?.trim() &&
    !isValidScheduledWorkDayForEmployee(options.employee, options.occurredAtIso)
  ) {
    return { authorized: false, code: "schedule_day_not_authorized" };
  }

  return { authorized: true, employeeForWindow: options.employee };
}
