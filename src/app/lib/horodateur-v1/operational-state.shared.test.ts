import { describe, expect, it } from "vitest";
import {
  buildOperationalStateEvents,
  computeStateFromEventTimeline,
  filterEventsForPayrollRecompute,
  findActivePendingPunchOutFromEvents,
  formatPendingPunchOutSubmittedMessage,
  hasCalendarDayOpenPunch,
  isOperationalQuarterActive,
  resolveActiveOpenShiftWorkDate,
  resolveLivePreferredOperationalState,
} from "./operational-state.shared";
import {
  classifyEventPhase1,
  isContinuableOpenShift,
  resolveOpenShiftStartAt,
} from "./rules";
import type { HorodateurPhase1EmployeeProfile, HorodateurPhase1EventRecord } from "./types";

function event(
  partial: Partial<HorodateurPhase1EventRecord> &
    Pick<HorodateurPhase1EventRecord, "id" | "event_type" | "status" | "occurred_at">
): HorodateurPhase1EventRecord {
  return {
    employee_id: 21,
    work_date: partial.work_date ?? "2026-06-05",
    week_start_date: "2026-06-01",
    ...partial,
  };
}

const vincentProfile: HorodateurPhase1EmployeeProfile = {
  employeeId: 21,
  organizationId: "org-oliem",
  organizationCompanyId: "company-oliem",
  authUserId: "auth-vincent",
  fullName: "Vincent Blouin",
  email: "blouin20100@gmail.com",
  phoneNumber: "4184566725",
  active: true,
  scheduleActive: true,
  primaryCompany: "oliem_solutions",
  scheduleStart: "07:00:00",
  scheduleEnd: "15:30:00",
  scheduledWorkDays: ["lundi", "mardi", "mercredi", "jeudi", "vendredi"],
  plannedWeeklyHours: 40,
  pauseMinutes: 15,
  lunchMinutes: 30,
  pausePaid: true,
  lunchPaid: false,
  expectedBreaksCount: 1,
  toleranceBeforeStartMinutes: 0,
  toleranceAfterEndMinutes: 0,
  maxShiftMinutes: 600,
  smsAlertQuartDebut: true,
  smsAlertQuartFin: true,
  smsAlertPauseDebut: true,
  smsAlertPauseFin: true,
  smsAlertDinnerDebut: true,
  smsAlertDinnerFin: true,
  smsAlertDepartTerrain: true,
  smsAlertArriveeTerrain: true,
  smsAlertSortie: true,
  smsAlertRetour: true,
  alertEmailEnabled: true,
  alertSmsEnabled: true,
  isDirectionAlertRecipient: false,
  weeklyScheduleConfig: null,
  canWorkForOliemSolutions: true,
  canWorkForTitanProduitsIndustriels: false,
};

const patrickProfile: HorodateurPhase1EmployeeProfile = {
  ...vincentProfile,
  employeeId: 7,
  fullName: "Dufour Patrick",
  scheduleStart: "06:30:00",
  scheduleEnd: "15:00:00",
};

describe("operational-state.shared — Vincent", () => {
  it("punch_out shift_too_long en_attente ferme l etat operationnel mais pas la paie", () => {
    const punchIn = event({
      id: "in-1",
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-06-05T11:00:00+00:00",
    });
    const punchOutPending = event({
      id: "out-pending",
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: "2026-06-05T21:00:00+00:00",
      exception_code: "shift_too_long",
    });

    const operational = computeStateFromEventTimeline(
      buildOperationalStateEvents([punchIn], [punchOutPending])
    );
    const payroll = computeStateFromEventTimeline(
      filterEventsForPayrollRecompute([punchIn, punchOutPending])
    );

    expect(operational.currentState).toBe("termine");
    expect(payroll.currentState).toBe("en_quart");
    expect(filterEventsForPayrollRecompute([punchIn, punchOutPending])).toHaveLength(1);
  });

  it("quart_fin automatique en_attente ne ferme pas le quart ouvert", () => {
    const punchIn = event({
      id: "in-1",
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-09-29T10:30:12.000Z",
      work_date: "2026-09-29",
    });
    const automaticPunchOut = event({
      id: "out-automatic",
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: "2026-09-29T19:10:23.000Z",
      work_date: "2026-09-29",
      actor_role: "systeme",
      source_kind: "automatique",
      exception_code: "missing_punch_adjustment",
    });

    const operational = computeStateFromEventTimeline(
      buildOperationalStateEvents([punchIn], [automaticPunchOut], "2026-09-29")
    );

    expect(operational.currentState).toBe("en_quart");
  });

  it("une fin automatique en attente ne bloque pas la vraie sortie, une sortie employe oui", () => {
    const punchIn = event({
      id: "in-1",
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-09-29T10:30:12.000Z",
      work_date: "2026-09-29",
    });
    const automaticPunchOut = event({
      id: "out-automatic",
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: "2026-09-29T19:00:00.000Z",
      work_date: "2026-09-29",
      actor_role: "systeme",
      source_kind: "automatique",
      exception_code: "missing_punch_adjustment",
    });
    const employeePunchOut = event({
      id: "out-employee",
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: "2026-09-29T21:00:00.000Z",
      work_date: "2026-09-29",
      actor_role: "employe",
      source_kind: "employe",
      exception_code: "shift_too_long",
    });

    expect(
      findActivePendingPunchOutFromEvents([automaticPunchOut], [punchIn])
    ).toBeNull();
    expect(
      findActivePendingPunchOutFromEvents([employeePunchOut], [punchIn])?.id
    ).toBe("out-employee");
  });

  it("second punch_out avec sortie deja en attente est detecte comme active pending", () => {
    const approved = [
      event({
        id: "in-1",
        event_type: "quart_debut",
        status: "approuve",
        occurred_at: "2026-06-05T11:00:00+00:00",
      }),
    ];
    const pendingOut = event({
      id: "out-pending",
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: "2026-06-05T21:00:00+00:00",
    });

    expect(findActivePendingPunchOutFromEvents([pendingOut], approved)?.id).toBe("out-pending");
    expect(
      findActivePendingPunchOutFromEvents([pendingOut, pendingOut], approved)?.id
    ).toBe("out-pending");
  });

  it("une sortie en attente d un quart precedent est depassee par une arrivee plus recente", () => {
    const previousArrival = event({
      id: "in-previous",
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-09-29T10:30:12.000Z",
      work_date: "2026-09-29",
    });
    const pendingExit = event({
      id: "out-previous",
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: "2026-09-29T21:00:00.000Z",
      work_date: "2026-09-29",
      actor_role: "employe",
      source_kind: "employe",
    });
    const nextArrival = event({
      id: "in-next",
      event_type: "quart_debut",
      status: "normal",
      occurred_at: "2026-09-30T10:30:00.000Z",
      work_date: "2026-09-30",
      actor_role: "employe",
      source_kind: "employe",
    });

    expect(
      findActivePendingPunchOutFromEvents(
        [pendingExit],
        [previousArrival, nextArrival]
      )
    ).toBeNull();
  });

  it("une sortie employe en attente du quart courant bloque encore un doublon", () => {
    const arrival = event({
      id: "in-current",
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-09-30T10:30:00.000Z",
      work_date: "2026-09-30",
    });
    const pendingExit = event({
      id: "out-current",
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: "2026-09-30T21:00:00.000Z",
      work_date: "2026-09-30",
      actor_role: "employe",
      source_kind: "employe",
    });

    expect(findActivePendingPunchOutFromEvents([pendingExit], [arrival])?.id).toBe(
      "out-current"
    );
  });

  it("formatte le message alreadySubmitted pour Vincent", () => {
    const message = formatPendingPunchOutSubmittedMessage("2026-06-05T10:40:26.034+00:00");
    expect(message).toContain("soumise");
    expect(message).toContain("direction");
    expect(message).toContain("continuer à utiliser l'horodateur");
    expect(message.toLowerCase()).not.toContain("refus");
  });
});

describe("operational-state.shared — Patrick", () => {
  it("punch_in 4 minutes avant horaire avec grace 10 min est accepte", () => {
    const occurredAt = "2026-06-05T10:26:22.187+00:00";
    const classification = classifyEventPhase1({
      employee: patrickProfile,
      currentState: null,
      latestApprovedEvents: [],
      allApprovedEvents: [],
      eventType: "quart_debut",
      occurredAt,
      actorRole: "employe",
    });

    expect(classification.status).toBe("normal");
    expect(classification.requiresApproval).toBe(false);
  });

  it("entree pending + sortie pending ne laisse pas l employe en_quart operationnel", () => {
    const punchInPending = event({
      id: "in-pending",
      employee_id: 7,
      event_type: "quart_debut",
      status: "en_attente",
      occurred_at: "2026-06-05T10:26:22.187+00:00",
      exception_code: "outside_schedule",
    });
    const punchOutPending = event({
      id: "out-pending",
      employee_id: 7,
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: "2026-06-05T18:00:21.822+00:00",
    });

    const operational = computeStateFromEventTimeline(
      buildOperationalStateEvents([], [punchOutPending])
    );
    const payroll = computeStateFromEventTimeline([]);

    expect(operational.currentState).toBe("termine");
    expect(payroll.currentState).toBe("hors_quart");
    expect(filterEventsForPayrollRecompute([punchInPending, punchOutPending])).toHaveLength(0);
  });
});

function stateForCalendar(options: {
  approved: HorodateurPhase1EventRecord[];
  pending?: HorodateurPhase1EventRecord[];
  calendarWorkDate: string;
  nowIso: string;
}) {
  const pending = options.pending ?? [];
  const operational = resolveLivePreferredOperationalState({
    approvedEvents: options.approved,
    pendingOperationalEvents: pending,
    calendarWorkDate: options.calendarWorkDate,
    nowIso: options.nowIso,
  });
  const stale =
    isOperationalQuarterActive(operational.currentState) &&
    !hasCalendarDayOpenPunch({
      approvedEvents: options.approved,
      pendingEvents: pending,
      calendarWorkDate: options.calendarWorkDate,
    }) &&
    !isContinuableOpenShift({
      openWorkDate: resolveActiveOpenShiftWorkDate(options.approved),
      calendarWorkDate: options.calendarWorkDate,
      openShiftStartAt: resolveOpenShiftStartAt(options.approved),
      occurredAt: options.nowIso,
    });
  return stale ? "hors_quart" : operational.currentState;
}

describe("operational-state.shared — état de quart périmé", () => {
  const decemberNow = "2026-12-06T15:00:00.000Z";

  it("une arrivée automatique en_attente du jour n ouvre pas le quart", () => {
    const automaticArrival = event({
      id: "auto-today",
      employee_id: 7,
      event_type: "quart_debut",
      status: "en_attente",
      occurred_at: "2026-12-06T11:30:00.000Z",
      work_date: "2026-12-06",
      source_kind: "automatique",
      actor_role: "systeme",
    });

    expect(
      stateForCalendar({
        approved: [],
        pending: [automaticArrival],
        calendarWorkDate: "2026-12-06",
        nowIso: decemberNow,
      })
    ).toBe("hors_quart");
  });

  it("une arrivée automatique en_attente d un jour antérieur n ouvre pas le quart", () => {
    const automaticArrival = event({
      id: "auto-dec4",
      employee_id: 7,
      event_type: "quart_debut",
      status: "en_attente",
      occurred_at: "2026-12-04T11:30:00.000Z",
      work_date: "2026-12-04",
      source_kind: "automatique",
      actor_role: "systeme",
    });

    expect(
      stateForCalendar({
        approved: [],
        pending: [automaticArrival],
        calendarWorkDate: "2026-12-06",
        nowIso: decemberNow,
      })
    ).toBe("hors_quart");
  });

  it("une sortie employé en attente de juin ne force pas termine en décembre", () => {
    const juneArrival = event({
      id: "june-in",
      employee_id: 7,
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-06-17T14:30:00.000Z",
      work_date: "2026-06-17",
      source_kind: "employe",
      actor_role: "employe",
    });
    const juneExit = event({
      id: "june-out",
      employee_id: 7,
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: "2026-06-17T19:01:05.000Z",
      work_date: "2026-06-17",
      source_kind: "employe",
      actor_role: "employe",
    });

    expect(
      stateForCalendar({
        approved: [juneArrival],
        pending: [juneExit],
        calendarWorkDate: "2026-12-06",
        nowIso: decemberNow,
      })
    ).toBe("hors_quart");
    expect(filterEventsForPayrollRecompute([juneArrival, juneExit])).toEqual([
      juneArrival,
    ]);
  });

  it("une sortie en attente suivie d une sortie approuvée ne ferme pas un quart ultérieur", () => {
    const arrival = event({
      id: "june5-in",
      employee_id: 13,
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-06-05T15:00:00.000Z",
      work_date: "2026-06-05",
      source_kind: "employe",
      actor_role: "employe",
    });
    const pendingExit = event({
      id: "june5-pending-out",
      employee_id: 13,
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: "2026-06-05T15:01:24.000Z",
      work_date: "2026-06-05",
      source_kind: "employe",
      actor_role: "employe",
    });
    const approvedExit = event({
      id: "june5-approved-out",
      employee_id: 13,
      event_type: "quart_fin",
      status: "approuve",
      occurred_at: "2026-06-05T15:02:12.000Z",
      work_date: "2026-06-05",
      source_kind: "employe",
      actor_role: "employe",
    });
    const laterArrival = event({
      id: "sept-in",
      employee_id: 13,
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-09-29T11:00:00.000Z",
      work_date: "2026-09-29",
      source_kind: "employe",
      actor_role: "employe",
    });

    expect(
      stateForCalendar({
        approved: [arrival, approvedExit, laterArrival],
        pending: [pendingExit],
        calendarWorkDate: "2026-12-06",
        nowIso: decemberNow,
      })
    ).toBe("hors_quart");
  });

  it("une arrivée employé approuvée aujourd hui ouvre le quart", () => {
    const arrival = event({
      id: "today-in",
      employee_id: 7,
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-12-07T11:30:00.000Z",
      work_date: "2026-12-07",
      source_kind: "employe",
      actor_role: "employe",
    });

    expect(
      stateForCalendar({
        approved: [arrival],
        calendarWorkDate: "2026-12-07",
        nowIso: "2026-12-07T16:00:00.000Z",
      })
    ).toBe("en_quart");
  });

  it("une sortie employé approuvée aujourd hui termine le quart", () => {
    const arrival = event({
      id: "today-in-closed",
      employee_id: 21,
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-12-07T12:00:00.000Z",
      work_date: "2026-12-07",
      source_kind: "employe",
      actor_role: "employe",
    });
    const exit = event({
      id: "today-out-approved",
      employee_id: 21,
      event_type: "quart_fin",
      status: "approuve",
      occurred_at: "2026-12-07T20:30:00.000Z",
      work_date: "2026-12-07",
      source_kind: "employe",
      actor_role: "employe",
    });

    expect(
      stateForCalendar({
        approved: [arrival, exit],
        calendarWorkDate: "2026-12-07",
        nowIso: "2026-12-07T21:00:00.000Z",
      })
    ).toBe("termine");
    expect(filterEventsForPayrollRecompute([arrival, exit])).toHaveLength(2);
  });

  it("une sortie employé en attente du quart du jour ferme l état opérationnel et pas la paie", () => {
    const arrival = event({
      id: "today-in-pending-out",
      employee_id: 7,
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-12-07T11:30:00.000Z",
      work_date: "2026-12-07",
      source_kind: "employe",
      actor_role: "employe",
    });
    const pendingExit = event({
      id: "today-pending-out",
      employee_id: 7,
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: "2026-12-07T20:00:00.000Z",
      work_date: "2026-12-07",
      source_kind: "employe",
      actor_role: "employe",
    });

    expect(
      stateForCalendar({
        approved: [arrival],
        pending: [pendingExit],
        calendarWorkDate: "2026-12-07",
        nowIso: "2026-12-07T20:05:00.000Z",
      })
    ).toBe("termine");
    expect(filterEventsForPayrollRecompute([arrival, pendingExit])).toEqual([arrival]);
  });

  it("un quart de nuit continuable reste ouvert après minuit", () => {
    const nightArrival = event({
      id: "night-in",
      employee_id: 21,
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-12-08T03:00:00.000Z",
      work_date: "2026-12-07",
      source_kind: "employe",
      actor_role: "employe",
    });

    expect(
      stateForCalendar({
        approved: [nightArrival],
        calendarWorkDate: "2026-12-08",
        nowIso: "2026-12-08T11:00:00.000Z",
      })
    ).toBe("en_quart");
  });

  it("une sortie en attente du quart de nuit continuable reste prise en compte", () => {
    const nightArrival = event({
      id: "night-in-exit",
      employee_id: 21,
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-12-08T03:00:00.000Z",
      work_date: "2026-12-07",
      source_kind: "employe",
      actor_role: "employe",
    });
    const nightExit = event({
      id: "night-out",
      employee_id: 21,
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: "2026-12-08T07:00:00.000Z",
      work_date: "2026-12-07",
      source_kind: "employe",
      actor_role: "employe",
    });

    expect(
      stateForCalendar({
        approved: [nightArrival],
        pending: [nightExit],
        calendarWorkDate: "2026-12-08",
        nowIso: "2026-12-08T11:30:00.000Z",
      })
    ).toBe("termine");
  });

  it("une sortie historique en attente ne ferme pas une nouvelle arrivée", () => {
    const oldExit = event({
      id: "old-out",
      employee_id: 21,
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: "2026-06-19T19:31:51.000Z",
      work_date: "2026-06-19",
      source_kind: "employe",
      actor_role: "employe",
    });
    const newArrival = event({
      id: "new-in",
      employee_id: 21,
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-12-07T12:00:00.000Z",
      work_date: "2026-12-07",
      source_kind: "employe",
      actor_role: "employe",
    });

    expect(
      stateForCalendar({
        approved: [newArrival],
        pending: [oldExit],
        calendarWorkDate: "2026-12-07",
        nowIso: "2026-12-07T16:00:00.000Z",
      })
    ).toBe("en_quart");
  });

  it("un refus de sortie ne ferme pas le quart", () => {
    const arrival = event({
      id: "refused-context-in",
      employee_id: 13,
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-12-07T12:00:00.000Z",
      work_date: "2026-12-07",
      source_kind: "employe",
      actor_role: "employe",
    });
    const refusedExit = event({
      id: "refused-out",
      employee_id: 13,
      event_type: "quart_fin",
      status: "refuse",
      occurred_at: "2026-12-07T20:00:00.000Z",
      work_date: "2026-12-07",
      source_kind: "employe",
      actor_role: "employe",
    });

    expect(
      stateForCalendar({
        approved: [arrival],
        pending: [refusedExit],
        calendarWorkDate: "2026-12-07",
        nowIso: "2026-12-07T20:30:00.000Z",
      })
    ).toBe("en_quart");
  });

  it("le calcul Oliem ignore les événements Titan et inversement", () => {
    const oliemArrival = event({
      id: "oliem-in",
      employee_id: 7,
      event_type: "quart_debut",
      status: "approuve",
      occurred_at: "2026-12-07T11:30:00.000Z",
      work_date: "2026-12-07",
      source_kind: "employe",
      actor_role: "employe",
      organization_id: "org_oliem_solution",
    });
    const titanPendingExit = event({
      id: "titan-out",
      employee_id: 16,
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: "2026-06-19T19:31:51.000Z",
      work_date: "2026-06-19",
      source_kind: "employe",
      actor_role: "employe",
      organization_id: "org_titan",
    });

    expect(
      stateForCalendar({
        approved: [oliemArrival],
        pending: [],
        calendarWorkDate: "2026-12-07",
        nowIso: "2026-12-07T16:00:00.000Z",
      })
    ).toBe("en_quart");
    expect(
      stateForCalendar({
        approved: [],
        pending: [titanPendingExit],
        calendarWorkDate: "2026-12-06",
        nowIso: decemberNow,
      })
    ).toBe("hors_quart");
  });
});
