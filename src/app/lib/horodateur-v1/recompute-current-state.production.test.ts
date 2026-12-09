import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveEmployeePunchGuidance } from "../employee-punch-guidance.shared";
import { isPunchConfirmedByServerReread } from "./punch-confirmation.shared";
import { classifyEventPhase1 } from "./rules";
import { formatAutoMissingExpectedPunchDetails } from "../horodateur-expected-punch-missing.shared";
import { resolveRecomputeCurrentState } from "./recompute-current-state.shared";
import type { HorodateurPhase1EventRecord } from "./types";

vi.mock("server-only", () => ({}));

const {
  listEventsForEmployee,
  getEmployeeById,
  countPendingExceptionsForEmployee,
  getShiftByEmployeeAndWorkDate,
  upsertCurrentState,
} = vi.hoisted(() => ({
  listEventsForEmployee: vi.fn(),
  getEmployeeById: vi.fn(),
  countPendingExceptionsForEmployee: vi.fn(),
  getShiftByEmployeeAndWorkDate: vi.fn(),
  upsertCurrentState: vi.fn(),
}));

vi.mock("@/app/lib/supabase/admin", () => ({
  createAdminSupabaseClient: vi.fn(),
}));

vi.mock("@/app/lib/app-alerts-dual-write.server", () => ({
  dualWriteHorodateurExceptionCreated: vi.fn(),
  findOpenAppAlertIdByDedupeKey: vi.fn(),
  getChauffeurCompanyKey: vi.fn(),
  logNotificationFailureAppAlert: vi.fn(),
  markHorodateurExceptionAppAlertHandled: vi.fn(),
  recordDeliveriesFromHorodateurDirectionNotify: vi.fn(),
}));

vi.mock("@/app/lib/notifications", () => ({
  notifyHorodateurLateness: vi.fn(),
  notifyDirectionOfHorodateurException: vi.fn(),
  notifyDirectionHorodateurPunchSms: vi.fn(),
  notifyEmployeeExpectedPunchSms: vi.fn(),
  notifyEmployeeHorodateurExceptionDecision: vi.fn(),
  notifyEmployeeHorodateurPunchSms: vi.fn(),
  notifyHorodateurLatenessDigest: vi.fn(),
}));

vi.mock("./repository", () => ({
  listEventsForEmployee,
  getEmployeeById,
  countPendingExceptionsForEmployee,
  getShiftByEmployeeAndWorkDate,
  upsertCurrentState,
  listActiveEmployees: vi.fn(),
  listApprovedScheduleRequestsForEmployee: vi.fn(),
  getDirectionAlertConfig: vi.fn(),
  listDirectionAlertRecipients: vi.fn(),
  getLatenessNotification: vi.fn(),
  getCurrentStateByEmployeeId: vi.fn(),
  listExceptionsForEmployeeWorkDate: vi.fn(),
  upsertLatenessNotification: vi.fn(),
  insertException: vi.fn(),
  hasExpectedPunchSmsNotificationLog: vi.fn(),
  insertHorodateurSmsAlertLog: vi.fn(),
  upsertDirectionAlertConfig: vi.fn(),
  getEmployeeByAuthUserId: vi.fn(),
  getEmployeeByIdForOrganization: vi.fn(),
  getEventById: vi.fn(),
  getExceptionById: vi.fn(),
  getExceptionByIdForOrganization: vi.fn(),
  insertEvent: vi.fn(),
  listPendingExceptions: vi.fn(),
  listPendingExceptionOrganizationIds: vi.fn(),
  listExceptionsForShift: vi.fn(),
  listShiftsForEmployeeWeek: vi.fn(),
  updateEventOccurredAt: vi.fn(),
  updateEventReviewStatus: vi.fn(),
  updateExceptionEscalationFields: vi.fn(),
  updateExceptionNotificationStatus: vi.fn(),
  updateExceptionReview: vi.fn(),
  attachShiftToException: vi.fn(),
}));

const WORK_DATE = "2026-09-29";
const ARRIVAL_AT = "2026-09-29T10:30:12.000Z";
const AUTOMATIC_END_AT = "2026-09-29T19:10:23.000Z";
const MIGRATION = readdirSync(join(process.cwd(), "supabase", "migrations"))
  .filter(
    (name) =>
      name.includes("recompute_horodateur_current_state") && name.endsWith(".sql")
  )
  .sort()
  .at(-1);
const sql = MIGRATION
  ? readFileSync(join(process.cwd(), "supabase", "migrations", MIGRATION), "utf8")
  : "";

function event(
  partial: Partial<HorodateurPhase1EventRecord> &
    Pick<HorodateurPhase1EventRecord, "id" | "event_type" | "status" | "occurred_at">
): HorodateurPhase1EventRecord {
  return {
    employee_id: 7,
    work_date: WORK_DATE,
    week_start_date: "2026-09-28",
    ...partial,
  };
}

describe("recomputeCurrentState after an automatic pending quart_fin", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("keeps the employee in service with punch-out available", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-29T20:30:00.000Z"));

    const arrival = event({
      id: "arrival",
      event_type: "quart_debut",
      status: "normal",
      occurred_at: ARRIVAL_AT,
      actor_role: "employe",
      source_kind: "employe",
    });
    const automaticEnd = event({
      id: "automatic-end",
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: AUTOMATIC_END_AT,
      actor_role: "systeme",
      source_kind: "automatique",
      exception_code: "missing_punch_adjustment",
      notes: formatAutoMissingExpectedPunchDetails({
        eventType: "quart_fin",
        workDate: WORK_DATE,
        scheduledLabel: "15:00",
      }),
    });

    listEventsForEmployee.mockImplementation(
      async (options: { statuses?: string[] }) => {
        const statuses = options.statuses ?? [];
        if (statuses.includes("en_attente") && !statuses.includes("normal")) {
          return [automaticEnd];
        }
        return [arrival];
      }
    );
    getEmployeeById.mockResolvedValue({
      employeeId: 7,
      pausePaid: false,
      organizationId: "org-oliem",
      organizationCompanyId: "company-oliem",
    });
    countPendingExceptionsForEmployee.mockResolvedValue(1);
    getShiftByEmployeeAndWorkDate.mockResolvedValue(null);

    const { recomputeCurrentState } = await import("./service");
    const serviceSource = readFileSync(
      join(process.cwd(), "src/app/lib/horodateur-v1/service.ts"),
      "utf8"
    );
    const escalationStart = serviceSource.indexOf(
      "export async function processMissingExpectedPunchEscalation"
    );
    const escalationBody = serviceSource.slice(escalationStart, escalationStart + 12000);
    const automaticInsert = escalationBody.indexOf('sourceKind: "automatique"');
    const recomputeCall = escalationBody.indexOf(
      "await recomputeCurrentState(employee.employeeId)"
    );
    expect(automaticInsert).toBeGreaterThanOrEqual(0);
    expect(recomputeCall).toBeGreaterThan(automaticInsert);

    const persisted = await recomputeCurrentState(7, { persist: false });

    expect(persisted.current_state).toBe("en_quart");
    expect(persisted.current_state).not.toBe("termine");
    expect(persisted.last_event_id).toBe("arrival");
    expect(persisted.last_event_id).not.toBe("automatic-end");
    expect(persisted.last_event_type).toBe("quart_debut");
    expect(persisted.last_event_at).toBe(ARRIVAL_AT);
    expect(
      resolveEmployeePunchGuidance({ currentState: persisted.current_state }).primary
    ).toEqual({ eventType: "punch_out", label: "Pointer ma sortie" });
    expect(upsertCurrentState).not.toHaveBeenCalled();

    const sqlMirror = resolveRecomputeCurrentState([
      {
        eventType: arrival.event_type,
        status: "normal",
        eventTime: arrival.occurred_at,
        sourceKind: arrival.source_kind,
        actorRole: arrival.actor_role,
      },
      {
        eventType: automaticEnd.event_type,
        status: "en_attente",
        eventTime: automaticEnd.occurred_at,
        sourceKind: automaticEnd.source_kind,
        actorRole: automaticEnd.actor_role,
      },
    ]);
    expect(sqlMirror).toEqual({
      currentState: "en_quart",
      lastEventType: "quart_debut",
    });
    expect(sql).toContain("'quart_fin'");
    expect(sql).toContain("e.event_type in ('quart_debut', 'punch_in')");
    expect(sql).toContain("'automatique'::public.horodateur_source_kind");
    expect(sql).toContain("'systeme'::public.horodateur_actor_role");
    expect(sql).toContain("'normal'::public.horodateur_event_status");
    expect(sql).toContain("'approuve'::public.horodateur_event_status");
  });

  it("keeps last_event_id on the real exit when a later automatic end is ignored", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-29T20:30:00.000Z"));

    const realExitAt = "2026-09-29T18:30:00.000Z";
    const arrival = event({
      id: "arrival",
      event_type: "quart_debut",
      status: "normal",
      occurred_at: ARRIVAL_AT,
      actor_role: "employe",
      source_kind: "employe",
    });
    const realExit = event({
      id: "real-exit",
      event_type: "quart_fin",
      status: "normal",
      occurred_at: realExitAt,
      actor_role: "employe",
      source_kind: "employe",
    });
    const automaticEnd = event({
      id: "automatic-end",
      event_type: "quart_fin",
      status: "en_attente",
      occurred_at: AUTOMATIC_END_AT,
      actor_role: "systeme",
      source_kind: "automatique",
      exception_code: "missing_punch_adjustment",
    });

    listEventsForEmployee.mockImplementation(
      async (options: { statuses?: string[] }) => {
        const statuses = options.statuses ?? [];
        if (statuses.includes("en_attente") && !statuses.includes("normal")) {
          return [automaticEnd];
        }
        return [arrival, realExit];
      }
    );
    getEmployeeById.mockResolvedValue({
      employeeId: 7,
      pausePaid: false,
      organizationId: "org-oliem",
      organizationCompanyId: "company-oliem",
    });
    countPendingExceptionsForEmployee.mockResolvedValue(1);
    getShiftByEmployeeAndWorkDate.mockResolvedValue(null);

    const { recomputeCurrentState } = await import("./service");
    const persisted = await recomputeCurrentState(7, { persist: false });

    expect(automaticEnd.status).toBe("en_attente");
    expect(realExit.status).toBe("normal");
    expect(realExit.occurred_at).toBe(realExitAt);
    expect(persisted.current_state).toBe("termine");
    expect(persisted.last_event_id).toBe("real-exit");
    expect(persisted.last_event_id).not.toBe("automatic-end");
    expect(persisted.last_event_type).toBe("quart_fin");
    expect(persisted.last_event_at).toBe(realExitAt);
    expect(
      isPunchConfirmedByServerReread({
        insertedEventId: realExit.id,
        lastEventId: persisted.last_event_id,
        currentState: persisted.current_state,
      })
    ).toBe(true);
    expect(upsertCurrentState).not.toHaveBeenCalled();
  });

  it("offers a new arrival the next day after a closed shift and an automatic placeholder", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-08T12:40:00.000Z"));

    const mondayIn = event({
      id: "monday-in",
      event_type: "quart_debut",
      status: "normal",
      occurred_at: "2026-12-07T11:26:01.057Z",
      work_date: "2026-12-07",
      actor_role: "employe",
      source_kind: "employe",
    });
    const mondayOut = event({
      id: "monday-out",
      event_type: "quart_fin",
      status: "normal",
      occurred_at: "2026-12-07T17:01:08.368Z",
      work_date: "2026-12-07",
      actor_role: "employe",
      source_kind: "employe",
    });
    const automaticArrival = event({
      id: "auto-tuesday-in",
      event_type: "quart_debut",
      status: "en_attente",
      occurred_at: "2026-12-08T11:30:00.000Z",
      work_date: "2026-12-08",
      actor_role: "systeme",
      source_kind: "automatique",
      exception_code: "missing_punch_adjustment",
    });

    listEventsForEmployee.mockImplementation(
      async (options: { statuses?: string[] }) => {
        const statuses = options.statuses ?? [];
        if (statuses.includes("en_attente") && !statuses.includes("normal")) {
          return [automaticArrival];
        }
        return [mondayIn, mondayOut];
      }
    );
    getEmployeeById.mockResolvedValue({
      employeeId: 7,
      pausePaid: true,
      organizationId: "org-oliem",
      organizationCompanyId: "company-oliem",
    });
    countPendingExceptionsForEmployee.mockResolvedValue(1);
    getShiftByEmployeeAndWorkDate.mockResolvedValue(null);

    const { recomputeCurrentState, buildEmployeeLatenessContext } = await import(
      "./service"
    );
    const persisted = await recomputeCurrentState(7, { persist: false });

    expect(persisted.current_state).toBe("hors_quart");
    expect(persisted.last_event_id).toBe("monday-out");
    expect(persisted.last_event_id).not.toBe("auto-tuesday-in");
    expect(
      resolveEmployeePunchGuidance({ currentState: persisted.current_state }).primary
    ).toEqual({ eventType: "punch_in", label: "Pointer mon arrivée" });

    const employee = {
      employeeId: 7,
      scheduleStart: "06:30:00",
      scheduleEnd: "15:00:00",
      scheduledWorkDays: ["lundi", "mardi", "mercredi", "jeudi", "vendredi"],
      toleranceBeforeStartMinutes: 10,
      weeklyScheduleConfig: null,
    };
    const pendingAuto = {
      id: "exception-auto",
      employee_id: 7,
      source_event_id: automaticArrival.id,
      exception_type: "missing_punch_adjustment" as const,
      status: "en_attente" as const,
    };
    expect(
      buildEmployeeLatenessContext({
        employee: employee as never,
        currentState: persisted,
        pendingExceptions: [pendingAuto as never],
        eventsToday: [automaticArrival],
        now: new Date("2026-12-08T12:40:00.000Z"),
      }).canPunchNow
    ).toBe(true);
    expect(
      buildEmployeeLatenessContext({
        employee: employee as never,
        currentState: persisted,
        pendingExceptions: [
          {
            ...pendingAuto,
            source_event_id: "employee-pending-in",
          } as never,
        ],
        eventsToday: [
          event({
            id: "employee-pending-in",
            event_type: "quart_debut",
            status: "en_attente",
            occurred_at: "2026-12-08T11:40:00.000Z",
            work_date: "2026-12-08",
            actor_role: "employe",
            source_kind: "employe",
          }),
        ],
        now: new Date("2026-12-08T12:40:00.000Z"),
      }).canPunchNow
    ).toBe(false);
    expect(
      buildEmployeeLatenessContext({
        employee: employee as never,
        currentState: persisted,
        pendingExceptions: [],
        eventsToday: [],
        effectiveSchedule: { kind: "off", approvedScheduleException: true },
        now: new Date("2026-12-08T12:40:00.000Z"),
      }).canPunchNow
    ).toBe(false);

    const classification = classifyEventPhase1({
      employee: {
        ...employee,
        pausePaid: true,
        lunchPaid: false,
        pauseMinutes: 30,
        lunchMinutes: 30,
        toleranceAfterEndMinutes: 0,
        maxShiftMinutes: 600,
      } as never,
      currentState: persisted,
      latestApprovedEvents: [],
      allApprovedEvents: [mondayIn, mondayOut],
      eventType: "quart_debut",
      occurredAt: "2026-12-08T12:40:00.000Z",
      actorRole: "employe",
    });
    expect(classification.status).toBe("normal");
    expect(classification.requiresApproval).toBe(false);
    expect(upsertCurrentState).not.toHaveBeenCalled();
  });

  it("keeps an overnight shift open inside the safety window and does not reopen it after the exit", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-08T12:00:00.000Z"));

    const nightIn = event({
      id: "night-in",
      event_type: "quart_debut",
      status: "normal",
      occurred_at: "2026-12-08T03:00:00.000Z",
      work_date: "2026-12-07",
      actor_role: "employe",
      source_kind: "employe",
    });
    listEventsForEmployee.mockImplementation(async () => [nightIn]);
    getEmployeeById.mockResolvedValue({
      employeeId: 21,
      pausePaid: true,
      organizationId: "org-oliem",
      organizationCompanyId: "company-oliem",
    });
    countPendingExceptionsForEmployee.mockResolvedValue(0);
    getShiftByEmployeeAndWorkDate.mockResolvedValue(null);

    const { recomputeCurrentState } = await import("./service");
    const openNight = await recomputeCurrentState(21, { persist: false });
    expect(openNight.current_state).toBe("en_quart");
    expect(
      resolveEmployeePunchGuidance({ currentState: openNight.current_state }).primary
        ?.eventType
    ).toBe("punch_out");

    const nightOut = event({
      id: "night-out",
      event_type: "quart_fin",
      status: "normal",
      occurred_at: "2026-12-08T07:00:00.000Z",
      work_date: "2026-12-07",
      actor_role: "employe",
      source_kind: "employe",
    });
    listEventsForEmployee.mockImplementation(
      async (options: { statuses?: string[] }) => {
        const statuses = options.statuses ?? [];
        if (statuses.includes("en_attente") && !statuses.includes("normal")) return [];
        return [nightIn, nightOut];
      }
    );
    const closedNight = await recomputeCurrentState(21, { persist: false });
    expect(closedNight.current_state).toBe("hors_quart");
    expect(closedNight.last_event_id).toBe("night-out");
    expect(
      resolveEmployeePunchGuidance({ currentState: closedNight.current_state }).primary
        ?.eventType
    ).toBe("punch_in");
  });
});
