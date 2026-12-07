import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type {
  HorodateurPhase1CurrentStateRecord,
  HorodateurPhase1EmployeeProfile,
  HorodateurPhase1EventRecord,
  HorodateurPhase1ShiftRecord,
} from "@/app/lib/horodateur-v1/types";
import { selectLiveHoursCounter } from "@/app/lib/employee-punch-guidance.shared";
import { selectDeterminingDisplayEvent } from "@/app/lib/horodateur-v1/recompute-current-state.shared";

vi.mock("server-only", () => ({}));

const { computeTodayLiveShiftDisplayMinutes } = await import(
  "@/app/lib/horodateur-v1/service"
);

const root = process.cwd();
const WORK_DATE = "2026-12-07";
const ARRIVAL = "2026-12-07T12:00:00.000Z";
const PLUS_60 = "2026-12-07T13:00:00.000Z";

const employee: HorodateurPhase1EmployeeProfile = {
  employeeId: 7,
  organizationId: "org-oliem",
  organizationCompanyId: "company-oliem",
  authUserId: "auth-7",
  fullName: "Employe test",
  email: "employe@example.test",
  phoneNumber: null,
  active: true,
  scheduleActive: true,
  primaryCompany: "oliem_solutions",
  scheduleStart: "07:00",
  scheduleEnd: "15:30",
  scheduledWorkDays: ["monday"],
  plannedWeeklyHours: 40,
  pauseMinutes: 15,
  lunchMinutes: 30,
  pausePaid: true,
  lunchPaid: false,
  expectedBreaksCount: 1,
  toleranceBeforeStartMinutes: 0,
  toleranceAfterEndMinutes: 0,
  maxShiftMinutes: 600,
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
};

function event(
  partial: Partial<HorodateurPhase1EventRecord> &
    Pick<HorodateurPhase1EventRecord, "id" | "event_type" | "status" | "occurred_at">
): HorodateurPhase1EventRecord {
  return {
    employee_id: 7,
    work_date: WORK_DATE,
    week_start_date: "2026-12-07",
    ...partial,
  };
}

function state(current: HorodateurPhase1CurrentStateRecord["current_state"]): HorodateurPhase1CurrentStateRecord {
  return {
    employee_id: 7,
    current_state: current,
    company_context: "oliem_solutions",
    has_open_exception: false,
    last_event_at: ARRIVAL,
    last_event_type: "quart_debut",
  };
}

function storedShift(payable: number): HorodateurPhase1ShiftRecord {
  return {
    id: "shift-1",
    employee_id: 7,
    work_date: WORK_DATE,
    week_start_date: "2026-12-07",
    company_context: "oliem_solutions",
    shift_start_at: ARRIVAL,
    shift_end_at: null,
    gross_minutes: 0,
    paid_break_minutes: 0,
    unpaid_break_minutes: 0,
    unpaid_lunch_minutes: 0,
    worked_minutes: payable,
    payable_minutes: payable,
    approved_exception_minutes: 0,
    pending_exception_minutes: 0,
    anomalies_count: payable === 0 ? 1 : 0,
    status: payable === 0 ? "ouvert" : "valide",
    last_recomputed_at: ARRIVAL,
  };
}

function display(input: {
  approved?: HorodateurPhase1EventRecord[];
  pending?: HorodateurPhase1EventRecord[];
  now: string;
  current?: HorodateurPhase1CurrentStateRecord["current_state"];
  storedPayable?: number;
  profile?: HorodateurPhase1EmployeeProfile;
}) {
  const approved = input.approved ?? [
    event({ id: "in", event_type: "quart_debut", status: "normal", occurred_at: ARRIVAL }),
  ];
  return computeTodayLiveShiftDisplayMinutes({
    employee: input.profile ?? employee,
    workDate: WORK_DATE,
    currentState: state(input.current ?? "en_quart"),
    todayShift: storedShift(input.storedPayable ?? 0),
    approvedEventsToday: approved,
    eventsToday: [...approved, ...(input.pending ?? [])],
    allApprovedEvents: approved,
    now: input.now,
  });
}

describe("live hours counter", () => {
  it("starts the open-shift counter from an accepted arrival and reaches 60 admissible minutes", () => {
    const live = display({ now: PLUS_60 });
    expect(live.hasOpenShiftAccrual).toBe(true);
    expect(live.livePayableMinutes).toBe(60);
    expect(live.officialPayableMinutes).toBe(0);
    const shown = selectLiveHoursCounter({
      currentState: "en_quart",
      nowMs: Date.parse(PLUS_60),
      officialStoredMinutes: 0,
      live,
    });
    expect(shown.provisional).toBe(true);
    expect(shown.minutes).toBe(60);
  });

  it("keeps moving one minute later without another database value", () => {
    const live = display({ now: PLUS_60 });
    const later = selectLiveHoursCounter({
      currentState: "en_quart",
      nowMs: Date.parse(PLUS_60) + 60_000,
      officialStoredMinutes: 0,
      live,
    });
    expect(later.minutes).toBe(61);
  });

  it("does not deduct a paid break that has no punch", () => {
    const live = display({ now: PLUS_60 });
    expect(employee.pausePaid).toBe(true);
    expect(live.livePayableMinutes).toBe(60);
  });

  it("excludes unpaid lunch and resumes after the return", () => {
    const mealStart = "2026-12-07T16:00:00.000Z";
    const duringLunch = "2026-12-07T16:20:00.000Z";
    const mealEnd = "2026-12-07T16:30:00.000Z";
    const afterReturn = "2026-12-07T16:40:00.000Z";
    const approvedDuring = [
      event({ id: "in", event_type: "quart_debut", status: "normal", occurred_at: ARRIVAL }),
      event({ id: "meal-start", event_type: "dinner_debut", status: "normal", occurred_at: mealStart }),
    ];
    const during = display({
      approved: approvedDuring,
      now: duringLunch,
      current: "en_diner",
    });
    expect(during.hasOpenShiftAccrual).toBe(false);
    expect(during.livePayableMinutes).toBe(240);
    expect(
      selectLiveHoursCounter({
        currentState: "en_diner",
        nowMs: Date.parse(duringLunch) + 5 * 60_000,
        officialStoredMinutes: 0,
        live: during,
      }).minutes
    ).toBe(240);

    const after = display({
      approved: [
        ...approvedDuring,
        event({ id: "meal-end", event_type: "dinner_fin", status: "normal", occurred_at: mealEnd }),
      ],
      now: afterReturn,
      current: "en_quart",
    });
    expect(after.hasOpenShiftAccrual).toBe(true);
    expect(after.livePayableMinutes).toBe(250);
  });

  it("shows the recalculated total after punch-out and does not keep accruing", () => {
    const exit = "2026-12-07T13:00:00.000Z";
    const live = display({
      approved: [
        event({ id: "in", event_type: "quart_debut", status: "normal", occurred_at: ARRIVAL }),
        event({ id: "out", event_type: "quart_fin", status: "normal", occurred_at: exit }),
      ],
      now: "2026-12-07T14:00:00.000Z",
      current: "termine",
      storedPayable: 60,
    });
    expect(live.hasOpenShiftAccrual).toBe(false);
    expect(live.livePayableMinutes).toBe(60);
    const shown = selectLiveHoursCounter({
      currentState: "termine",
      nowMs: Date.parse("2026-12-07T15:00:00.000Z"),
      officialStoredMinutes: 60,
      live,
    });
    expect(shown).toEqual({ minutes: 60, provisional: false });
  });

  it("does not credit a pending, refused or duplicate arrival", () => {
    const pending = display({
      approved: [],
      pending: [
        event({ id: "pending", event_type: "quart_debut", status: "en_attente", occurred_at: ARRIVAL }),
      ],
      now: PLUS_60,
      current: "hors_quart",
    });
    expect(pending.livePayableMinutes).toBe(0);
    expect(pending.pendingPunchBlocksAccrual).toBe(true);

    const refused = display({
      approved: [],
      now: PLUS_60,
      current: "hors_quart",
    });
    expect(refused.livePayableMinutes).toBe(0);

    const duplicate = display({
      approved: [
        event({ id: "in", event_type: "quart_debut", status: "normal", occurred_at: ARRIVAL }),
        event({
          id: "in-2",
          event_type: "quart_debut",
          status: "normal",
          occurred_at: "2026-12-07T12:30:00.000Z",
        }),
      ],
      now: PLUS_60,
    });
    expect(duplicate.livePayableMinutes).toBe(60);
  });

  it("keeps an open shift moving when the only meal and exit are automatic placeholders", () => {
    const pending = [
      event({
        id: "auto-meal-start",
        event_type: "dinner_debut",
        status: "en_attente",
        occurred_at: "2026-12-07T17:00:00.000Z",
        source_kind: "automatique",
        actor_role: "systeme",
      }),
      event({
        id: "auto-meal-end",
        event_type: "dinner_fin",
        status: "en_attente",
        occurred_at: "2026-12-07T17:30:00.000Z",
        source_kind: "automatique",
        actor_role: "systeme",
      }),
      event({
        id: "auto-out",
        event_type: "quart_fin",
        status: "en_attente",
        occurred_at: "2026-12-07T20:30:00.000Z",
        source_kind: "automatique",
        actor_role: "systeme",
      }),
    ];
    const live = display({
      now: "2026-12-07T22:00:00.000Z",
      pending,
    });
    expect(live.officialPayableMinutes).toBe(0);
    expect(live.livePayableMinutes).toBe(570);
    expect(live.liveWorkedMinutes).toBe(570);
    expect(live.uncertainUnpaidLunchMinutes).toBe(30);
    expect(live.pendingPunchBlocksAccrual).toBe(false);
    expect(live.hasOpenShiftAccrual).toBe(true);
    expect(pending.map((item) => item.status)).toEqual(["en_attente", "en_attente", "en_attente"]);
    const openEvents = [
      event({ id: "in", event_type: "quart_debut", status: "normal", occurred_at: ARRIVAL }),
      ...pending,
    ];
    expect(selectDeterminingDisplayEvent(openEvents, { shiftClosed: false })?.id).toBe("in");
    const shown = selectLiveHoursCounter({
      currentState: "en_quart",
      nowMs: Date.parse("2026-12-07T22:00:00.000Z"),
      officialStoredMinutes: 0,
      live,
    });
    expect(shown).toEqual({ minutes: 570, provisional: true });
  });

  it("does not accrue through an automatic unpaid lunch window that is still open", () => {
    const live = display({
      now: "2026-12-07T17:15:00.000Z",
      pending: [
        event({
          id: "auto-meal-start",
          event_type: "dinner_debut",
          status: "en_attente",
          occurred_at: "2026-12-07T17:00:00.000Z",
          source_kind: "automatique",
        }),
        event({
          id: "auto-meal-end",
          event_type: "dinner_fin",
          status: "en_attente",
          occurred_at: "2026-12-07T17:30:00.000Z",
          source_kind: "automatique",
        }),
      ],
    });
    expect(live.livePayableMinutes).toBe(300);
    expect(live.uncertainUnpaidLunchMinutes).toBe(15);
    expect(live.officialPayableMinutes).toBe(0);
    expect(live.hasOpenShiftAccrual).toBe(false);
    expect(live.pendingPunchBlocksAccrual).toBe(false);
  });

  it("does not deduct the automatic lunch twice when the meal is already confirmed and unpaid", () => {
    const mealStart = "2026-12-07T16:00:00.000Z";
    const mealEnd = "2026-12-07T16:30:00.000Z";
    const afterReturn = "2026-12-07T16:40:00.000Z";
    const live = display({
      approved: [
        event({ id: "in", event_type: "quart_debut", status: "normal", occurred_at: ARRIVAL }),
        event({ id: "meal-start", event_type: "dinner_debut", status: "normal", occurred_at: mealStart }),
        event({ id: "meal-end", event_type: "dinner_fin", status: "normal", occurred_at: mealEnd }),
      ],
      pending: [
        event({
          id: "auto-meal-start",
          event_type: "dinner_debut",
          status: "en_attente",
          occurred_at: mealStart,
          source_kind: "automatique",
        }),
        event({
          id: "auto-meal-end",
          event_type: "dinner_fin",
          status: "en_attente",
          occurred_at: mealEnd,
          source_kind: "automatique",
        }),
      ],
      now: afterReturn,
      current: "en_quart",
    });
    expect(live.livePayableMinutes).toBe(250);
    expect(live.uncertainUnpaidLunchMinutes).toBe(0);
    expect(live.officialPayableMinutes).toBe(0);
  });

  it("still caps the provisional counter on an employee-submitted pending meal", () => {
    const pendingMeal = event({
      id: "employee-meal",
      event_type: "dinner_debut",
      status: "en_attente",
      occurred_at: PLUS_60,
      source_kind: "employe",
      actor_role: "employe",
    });
    const live = display({
      pending: [pendingMeal],
      now: "2026-12-07T15:00:00.000Z",
    });
    expect(live.livePayableMinutes).toBe(60);
    expect(live.pendingPunchBlocksAccrual).toBe(true);
    expect(live.uncertainUnpaidLunchMinutes).toBe(0);
    expect(pendingMeal.status).toBe("en_attente");
  });

  it("keeps paid breaks inside the provisional total when no break was punched", () => {
    const live = display({
      now: "2026-12-07T22:00:00.000Z",
      pending: [
        event({
          id: "auto-meal-start",
          event_type: "dinner_debut",
          status: "en_attente",
          occurred_at: "2026-12-07T17:00:00.000Z",
          source_kind: "automatique",
        }),
        event({
          id: "auto-meal-end",
          event_type: "dinner_fin",
          status: "en_attente",
          occurred_at: "2026-12-07T17:30:00.000Z",
          source_kind: "automatique",
        }),
      ],
    });
    expect(employee.pausePaid).toBe(true);
    expect(employee.pauseMinutes).toBe(15);
    expect(live.livePayableMinutes).toBe(570);
  });

  it("keeps Patrick's official total and shows the real exit before a later automatic dinner end", () => {
    const punchIn = "2026-12-07T11:26:01.000Z";
    const punchOut = "2026-12-07T17:01:08.000Z";
    const automaticDinnerEnd = event({
      id: "auto-meal-end",
      event_type: "dinner_fin",
      status: "en_attente",
      occurred_at: "2026-12-07T17:30:00.000Z",
      source_kind: "automatique",
      actor_role: "systeme",
    });
    const realExit = event({
      id: "out",
      event_type: "quart_fin",
      status: "normal",
      occurred_at: punchOut,
      source_kind: "employe",
    });
    const events = [
      event({
        id: "in",
        event_type: "quart_debut",
        status: "normal",
        occurred_at: punchIn,
        source_kind: "employe",
      }),
      event({
        id: "auto-meal-start",
        event_type: "dinner_debut",
        status: "en_attente",
        occurred_at: "2026-12-07T17:00:00.000Z",
        source_kind: "automatique",
      }),
      realExit,
      automaticDinnerEnd,
    ];
    const live = display({
      approved: [events[0], realExit],
      pending: [events[1], automaticDinnerEnd],
      now: "2026-12-07T22:00:00.000Z",
      current: "termine",
      storedPayable: 331,
      profile: { ...employee, scheduleStart: "06:30", scheduleEnd: "15:00" },
    });
    expect(live.officialPayableMinutes).toBe(331);
    expect(live.livePayableMinutes).toBe(331);
    expect(live.uncertainUnpaidLunchMinutes).toBe(0);
    expect(live.hasOpenShiftAccrual).toBe(false);
    expect(automaticDinnerEnd.status).toBe("en_attente");
    expect(selectDeterminingDisplayEvent(events, { shiftClosed: true })?.id).toBe("out");
    expect(selectDeterminingDisplayEvent(events, { shiftClosed: false })?.id).toBe("out");
  });

  it("keeps the employee read path from rewriting the open shift", () => {
    const source = readFileSync(
      join(root, "src/app/lib/horodateur-v1/service.ts"),
      "utf8"
    );
    const start = source.indexOf("export async function getEmployeeDashboardSnapshotByAuthUserId");
    const end = source.indexOf("export async function getEmployeeHistoryByAuthUserId");
    const dashboard = source.slice(start, end);
    expect(dashboard).toContain("persist: false");
    expect(dashboard.match(/persist: false/g)?.length).toBe(2);
    expect(source).toContain("computeTodayLiveShiftDisplayMinutes");
    const punch = readFileSync(join(root, "src/app/api/horodateur/punch/route.ts"), "utf8");
    expect(punch).toContain("todayTimeDisplay: snapshot.todayTimeDisplay");
    expect(punch).not.toContain("persist: false");
  });
});
