import { describe, expect, it, vi } from "vitest";

import { hororaPortalRoleAllows } from "@/app/lib/auth/horora-role-model.shared";
import {
  createEmptyWeeklyScheduleConfig,
  type WeeklyScheduleConfig,
} from "@/app/lib/weekly-schedule";
import { buildEmployeeLatenessContext } from "./service";
import { evaluatePunchInDayAuthorization } from "./punch-schedule-gate.shared";
import type {
  HorodateurPhase1CurrentStateRecord,
  HorodateurPhase1EmployeeProfile,
} from "./types";

vi.mock("server-only", () => ({}));

const MONDAY_TORONTO = "2026-12-07T15:00:00.000Z";
const FRIDAY_TORONTO = "2026-12-04T15:00:00.000Z";
const SUNDAY_TORONTO = "2026-12-07T04:30:00.000Z";

function employee(
  overrides: Partial<HorodateurPhase1EmployeeProfile> = {}
): HorodateurPhase1EmployeeProfile {
  return {
    employeeId: 10,
    organizationId: null,
    organizationCompanyId: null,
    authUserId: null,
    fullName: "Profil test",
    email: null,
    phoneNumber: null,
    active: true,
    scheduleActive: true,
    primaryCompany: "oliem_solutions",
    scheduleStart: "06:00",
    scheduleEnd: "16:00",
    scheduledWorkDays: ["lundi"],
    plannedWeeklyHours: null,
    pausePaid: true,
    pauseMinutes: 15,
    lunchPaid: false,
    lunchMinutes: 30,
    expectedBreaksCount: null,
    toleranceBeforeStartMinutes: 0,
    toleranceAfterEndMinutes: 0,
    maxShiftMinutes: 720,
    smsAlertQuartDebut: false,
    smsAlertQuartFin: false,
    smsAlertPauseDebut: false,
    smsAlertPauseFin: false,
    smsAlertDinnerDebut: false,
    smsAlertDinnerFin: false,
    smsAlertDepartTerrain: false,
    smsAlertArriveeTerrain: false,
    smsAlertSortie: false,
    smsAlertRetour: false,
    alertEmailEnabled: false,
    alertSmsEnabled: false,
    isDirectionAlertRecipient: false,
    weeklyScheduleConfig: null,
    canWorkForOliemSolutions: true,
    canWorkForTitanProduitsIndustriels: false,
    ...overrides,
  };
}

function weeklyWithMonday(): WeeklyScheduleConfig {
  const config = createEmptyWeeklyScheduleConfig();
  config.days.monday = {
    ...config.days.monday,
    active: true,
    start: "06:00",
    end: "16:00",
  };
  return config;
}

function state(
  current: HorodateurPhase1CurrentStateRecord["current_state"]
): HorodateurPhase1CurrentStateRecord {
  return {
    employee_id: 10,
    current_state: current,
    company_context: "oliem_solutions",
    has_open_exception: false,
  };
}

function canPunch(profile: HorodateurPhase1EmployeeProfile, occurredAt: string) {
  return buildEmployeeLatenessContext({
    employee: profile,
    currentState: state("hors_quart"),
    pendingExceptions: [],
    eventsToday: [],
    now: new Date(occurredAt),
  }).canPunchNow;
}

describe("punch schedule gate", () => {
  it("authorizes an active Monday and refuses an inactive Friday on the same grid", () => {
    const profile = employee({ weeklyScheduleConfig: weeklyWithMonday() });

    expect(
      evaluatePunchInDayAuthorization({
        employee: profile,
        occurredAtIso: MONDAY_TORONTO,
      }).authorized
    ).toBe(true);
    expect(canPunch(profile, MONDAY_TORONTO)).toBe(true);

    const friday = evaluatePunchInDayAuthorization({
      employee: profile,
      occurredAtIso: FRIDAY_TORONTO,
    });
    expect(friday.authorized).toBe(false);
    if (!friday.authorized) {
      expect(friday.code).toBe("schedule_day_not_authorized");
    }
    expect(canPunch(profile, FRIDAY_TORONTO)).toBe(false);
  });

  it("does not let a contradictory permanent Monday authorize an inactive weekly grid", () => {
    const profile = employee({
      scheduledWorkDays: ["lundi"],
      weeklyScheduleConfig: createEmptyWeeklyScheduleConfig(),
    });
    const decision = evaluatePunchInDayAuthorization({
      employee: profile,
      occurredAtIso: MONDAY_TORONTO,
    });

    expect(decision.authorized).toBe(false);
    expect(canPunch(profile, MONDAY_TORONTO)).toBe(false);
  });

  it("keeps a historical profile without a weekly grid on its permanent days", () => {
    const profile = employee({ weeklyScheduleConfig: null, scheduledWorkDays: ["lundi"] });

    expect(canPunch(profile, MONDAY_TORONTO)).toBe(true);
    expect(canPunch(profile, FRIDAY_TORONTO)).toBe(false);
  });

  it("keeps a historical profile with no listed days and a start time able to punch", () => {
    const profile = employee({
      weeklyScheduleConfig: null,
      scheduledWorkDays: [],
      scheduleStart: "06:00",
    });

    expect(canPunch(profile, MONDAY_TORONTO)).toBe(true);
    expect(canPunch(profile, FRIDAY_TORONTO)).toBe(true);
  });

  it("lets an approved work exception override an inactive grid", () => {
    const profile = employee({
      weeklyScheduleConfig: createEmptyWeeklyScheduleConfig(),
    });
    const decision = evaluatePunchInDayAuthorization({
      employee: profile,
      occurredAtIso: FRIDAY_TORONTO,
      effectiveSchedule: { kind: "work", start: "09:00", end: "12:00" },
    });

    expect(decision.authorized).toBe(true);
    if (decision.authorized) {
      expect(decision.employeeForWindow.scheduleStart).toBe("09:00");
      expect(decision.employeeForWindow.scheduleEnd).toBe("12:00");
    }
  });

  it("refuses an approved day off before the weekly grid", () => {
    const profile = employee({ weeklyScheduleConfig: weeklyWithMonday() });
    const decision = evaluatePunchInDayAuthorization({
      employee: profile,
      occurredAtIso: MONDAY_TORONTO,
      effectiveSchedule: { kind: "off" },
    });

    expect(decision).toEqual({
      authorized: false,
      code: "approved_schedule_day_off",
    });
    expect(
      buildEmployeeLatenessContext({
        employee: profile,
        currentState: state("hors_quart"),
        pendingExceptions: [],
        eventsToday: [],
        effectiveSchedule: { kind: "off", approvedScheduleException: true },
        now: new Date(MONDAY_TORONTO),
      }).canPunchNow
    ).toBe(false);
  });

  it("uses the America/Toronto calendar date", () => {
    const profile = employee({ weeklyScheduleConfig: weeklyWithMonday() });
    const decision = evaluatePunchInDayAuthorization({
      employee: profile,
      occurredAtIso: SUNDAY_TORONTO,
    });

    expect(decision.authorized).toBe(false);
  });

  it("keeps punch permission on the employee role only", () => {
    expect(hororaPortalRoleAllows("employe", "punch_in_out")).toBe(true);
    expect(hororaPortalRoleAllows("direction", "punch_in_out")).toBe(false);
    expect(hororaPortalRoleAllows("admin", "punch_in_out")).toBe(false);
  });
});
