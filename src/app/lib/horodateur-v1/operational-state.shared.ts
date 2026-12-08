import {
  isAutomaticMissingPendingPunchIn,
  isAutomaticMissingPendingPunchOut,
} from "./recompute-current-state.shared";
import {
  getEventOccurredAt,
  getLocalWorkDate,
  isApprovedHorodateurEventStatus,
  isContinuableOpenShift,
  resolveOpenShiftStartAt,
  shouldTreatApprovedEventAsShiftStart,
  toCanonicalEventType,
} from "./rules";
import type {
  HorodateurPhase1EventRecord,
  HorodateurPhase1StateKind,
} from "./types";

export function sortHorodateurEventsByOccurredAt(
  events: HorodateurPhase1EventRecord[]
): HorodateurPhase1EventRecord[] {
  return [...events].sort((left, right) => {
    const leftAt = getEventOccurredAt(left);
    const rightAt = getEventOccurredAt(right);
    if (!leftAt && !rightAt) {
      return String(left.id).localeCompare(String(right.id));
    }
    if (!leftAt) {
      return -1;
    }
    if (!rightAt) {
      return 1;
    }
    const delta = new Date(leftAt).getTime() - new Date(rightAt).getTime();
    if (delta !== 0) {
      return delta;
    }
    if (left.status !== right.status) {
      return left.status === "en_attente" ? 1 : -1;
    }
    return String(left.id).localeCompare(String(right.id));
  });
}

export function eventWorkDate(
  event: HorodateurPhase1EventRecord
): string | null {
  if (event.work_date?.trim()) {
    return event.work_date.trim();
  }
  const occurredAt = getEventOccurredAt(event);
  return occurredAt ? getLocalWorkDate(occurredAt) : null;
}

export function isCalendarDayPunchIn(
  event: HorodateurPhase1EventRecord,
  calendarWorkDate: string
): boolean {
  return (
    toCanonicalEventType(event.event_type) === "punch_in" &&
    eventWorkDate(event) === calendarWorkDate
  );
}

export function selectLivePendingOperationalEvents(
  pendingEvents: HorodateurPhase1EventRecord[],
  calendarWorkDate: string
): HorodateurPhase1EventRecord[] {
  return pendingEvents.filter((event) => {
    if (event.status !== "en_attente") {
      return false;
    }
    const canonical = toCanonicalEventType(event.event_type);
    if (canonical === "punch_out") {
      return !isAutomaticMissingPendingPunchOut(event);
    }
    return (
      canonical === "punch_in" &&
      eventWorkDate(event) === calendarWorkDate &&
      !isAutomaticMissingPendingPunchIn(event)
    );
  });
}

export function buildOperationalStateEvents(
  approvedEvents: HorodateurPhase1EventRecord[],
  pendingOperationalEvents: HorodateurPhase1EventRecord[],
  calendarWorkDate?: string,
  options?: {
    nowIso?: string;
    shiftContextEvents?: HorodateurPhase1EventRecord[];
  }
): HorodateurPhase1EventRecord[] {
  const pending =
    calendarWorkDate != null
      ? pendingEventsForCalendarShift(
          approvedEvents,
          pendingOperationalEvents,
          calendarWorkDate,
          options
        )
      : pendingOperationalEvents.filter(
          (event) =>
            event.status === "en_attente" &&
            toCanonicalEventType(event.event_type) === "punch_out" &&
            !isAutomaticMissingPendingPunchOut(event)
        );
  return sortHorodateurEventsByOccurredAt([
    ...approvedEvents,
    ...pending,
  ]);
}

function pendingEventsForCalendarShift(
  timelineApprovedEvents: HorodateurPhase1EventRecord[],
  pendingOperationalEvents: HorodateurPhase1EventRecord[],
  calendarWorkDate: string,
  options?: {
    nowIso?: string;
    shiftContextEvents?: HorodateurPhase1EventRecord[];
  }
): HorodateurPhase1EventRecord[] {
  const livePending = selectLivePendingOperationalEvents(
    pendingOperationalEvents,
    calendarWorkDate
  );
  const shiftContext = options?.shiftContextEvents ?? timelineApprovedEvents;
  const applicablePunchOutIds = new Set(
    selectPendingPunchOutsForCurrentShift({
      pendingEvents: livePending,
      approvedEvents: shiftContext,
      calendarWorkDate,
      nowIso: options?.nowIso ?? new Date().toISOString(),
    }).map((event) => event.id)
  );
  return livePending.filter((event) => {
    if (toCanonicalEventType(event.event_type) !== "punch_out") {
      return true;
    }
    return applicablePunchOutIds.has(event.id);
  });
}

/**
 * Une sortie employé en attente ne ferme le quart que si elle appartient
 * encore au quart continuable. Une sortie de juin, ou une sortie déjà suivie
 * d'une arrivée ou d'une sortie approuvée, ne force pas « termine » en décembre.
 * Un quart de nuit continuable (même date métier, ou lendemain dans les 14 h)
 * conserve sa sortie en attente.
 */
export function selectPendingPunchOutsForCurrentShift(options: {
  pendingEvents: HorodateurPhase1EventRecord[];
  approvedEvents: HorodateurPhase1EventRecord[];
  calendarWorkDate: string;
  nowIso: string;
}): HorodateurPhase1EventRecord[] {
  const active = findActivePendingPunchOutFromEvents(
    options.pendingEvents,
    options.approvedEvents
  );
  if (!active) {
    return [];
  }

  const pendingWorkDate = eventWorkDate(active);
  const pendingAt = getEventOccurredAt(active);
  const openWorkDate = resolveActiveOpenShiftWorkDate(options.approvedEvents);
  const openShiftStartAt = resolveOpenShiftStartAt(options.approvedEvents);
  const continuable = isContinuableOpenShift({
    openWorkDate,
    calendarWorkDate: options.calendarWorkDate,
    openShiftStartAt,
    occurredAt: options.nowIso,
  });
  const openStartMs = openShiftStartAt ? new Date(openShiftStartAt).getTime() : null;
  const pendingMs = pendingAt ? new Date(pendingAt).getTime() : null;

  if (
    openStartMs != null &&
    pendingMs != null &&
    openStartMs > pendingMs
  ) {
    return [];
  }

  if (pendingWorkDate === options.calendarWorkDate) {
    return [active];
  }

  if (!continuable || !openWorkDate) {
    return [];
  }

  if (pendingWorkDate === openWorkDate) {
    return [active];
  }

  if (pendingMs != null && openStartMs != null && pendingMs >= openStartMs) {
    return [active];
  }

  return [];
}

export function hasCalendarDayOpenPunch(input: {
  approvedEvents: HorodateurPhase1EventRecord[];
  pendingEvents?: HorodateurPhase1EventRecord[];
  calendarWorkDate: string;
}): boolean {
  if (input.approvedEvents.some((event) => isCalendarDayPunchIn(event, input.calendarWorkDate))) {
    return true;
  }
  return (input.pendingEvents ?? []).some(
    (event) =>
      isCalendarDayPunchIn(event, input.calendarWorkDate) &&
      !isAutomaticMissingPendingPunchIn(event)
  );
}

export function isOperationalQuarterActive(
  state: HorodateurPhase1StateKind | null | undefined
): boolean {
  return state === "en_quart" || state === "en_pause" || state === "en_diner";
}

/**
 * A previous calendar day's completed shift must not stay « termine » on a new
 * day. A punch-out dated today, including an employee exit still pending, keeps
 * the same-day lock. An automatic missing punch-out does not.
 */
export function isStaleCompletedShift(options: {
  operationalState: HorodateurPhase1StateKind;
  approvedEvents: HorodateurPhase1EventRecord[];
  pendingEvents: HorodateurPhase1EventRecord[];
  calendarWorkDate: string;
}): boolean {
  if (options.operationalState !== "termine") return false;
  const closedToday = [...options.approvedEvents, ...options.pendingEvents].some(
    (event) => {
      if (toCanonicalEventType(event.event_type) !== "punch_out") return false;
      if (event.status === "refuse") return false;
      if (isAutomaticMissingPendingPunchOut(event)) return false;
      return eventWorkDate(event) === options.calendarWorkDate;
    }
  );
  return !closedToday;
}

export function selectCalendarDayStateEvents(
  approvedEvents: HorodateurPhase1EventRecord[],
  pendingOperationalEvents: HorodateurPhase1EventRecord[],
  calendarWorkDate: string,
  nowIso?: string
): HorodateurPhase1EventRecord[] {
  const approvedToday = approvedEvents.filter(
    (event) => eventWorkDate(event) === calendarWorkDate
  );
  return buildOperationalStateEvents(
    approvedToday,
    pendingOperationalEvents,
    calendarWorkDate,
    { nowIso, shiftContextEvents: approvedEvents }
  );
}

/**
 * Live / employee operational state prefers the calendar-day timeline so a
 * historical open shift (ex. 4 juin) cannot hide or replace today's punch.
 */
export function resolveLivePreferredOperationalState(options: {
  approvedEvents: HorodateurPhase1EventRecord[];
  pendingOperationalEvents: HorodateurPhase1EventRecord[];
  calendarWorkDate: string;
  ignorePaidBreakPunches?: boolean;
  nowIso?: string;
}): HorodateurOperationalStateResult {
  const ignorePaidBreakPunches = options.ignorePaidBreakPunches ?? false;
  const nowIso = options.nowIso;
  const calendarState = computeStateFromEventTimeline(
    selectCalendarDayStateEvents(
      options.approvedEvents,
      options.pendingOperationalEvents,
      options.calendarWorkDate,
      nowIso
    ),
    { ignorePaidBreakPunches }
  );
  if (
    isOperationalQuarterActive(calendarState.currentState) ||
    calendarState.currentState === "termine"
  ) {
    return calendarState;
  }
  return computeStateFromEventTimeline(
    buildOperationalStateEvents(
      options.approvedEvents,
      options.pendingOperationalEvents,
      options.calendarWorkDate,
      { nowIso }
    ),
    { ignorePaidBreakPunches }
  );
}

export type HorodateurOperationalStateResult = {
  currentState: HorodateurPhase1StateKind;
  activeShiftStartEventId: string | null;
  activePauseStartEventId: string | null;
  activeDinnerStartEventId: string | null;
  hasSequenceAnomaly: boolean;
};

export function computeStateFromEventTimeline(
  events: HorodateurPhase1EventRecord[],
  options?: { ignorePaidBreakPunches?: boolean }
): HorodateurOperationalStateResult {
  const ignorePaidBreakPunches = options?.ignorePaidBreakPunches ?? false;
  const orderedEvents = sortHorodateurEventsByOccurredAt(events);

  let currentState: HorodateurPhase1StateKind = "hors_quart";
  let activeShiftStartEventId: string | null = null;
  let activePauseStartEventId: string | null = null;
  let activeDinnerStartEventId: string | null = null;
  let hasSequenceAnomaly = false;

  for (const event of orderedEvents) {
    const canonicalEventType = toCanonicalEventType(event.event_type);

    if (!canonicalEventType) {
      hasSequenceAnomaly = true;
      continue;
    }

    if (
      ignorePaidBreakPunches &&
      (canonicalEventType === "break_start" || canonicalEventType === "break_end")
    ) {
      continue;
    }

    if (
      canonicalEventType === "punch_in" ||
      (canonicalEventType === "retroactive_entry" &&
        shouldTreatApprovedEventAsShiftStart(event, orderedEvents))
    ) {
      currentState = "en_quart";
      activeShiftStartEventId = event.id;
      activePauseStartEventId = null;
      activeDinnerStartEventId = null;
      continue;
    }

    if (canonicalEventType === "break_start") {
      if (currentState === "en_quart") {
        currentState = "en_pause";
        activePauseStartEventId = event.id;
      } else {
        hasSequenceAnomaly = true;
      }
      continue;
    }

    if (canonicalEventType === "break_end") {
      if (currentState === "en_pause") {
        currentState = "en_quart";
        activePauseStartEventId = null;
      } else {
        hasSequenceAnomaly = true;
      }
      continue;
    }

    if (canonicalEventType === "meal_start") {
      if (currentState === "en_quart") {
        currentState = "en_diner";
        activeDinnerStartEventId = event.id;
      } else {
        hasSequenceAnomaly = true;
      }
      continue;
    }

    if (canonicalEventType === "meal_end") {
      if (currentState === "en_diner") {
        currentState = "en_quart";
        activeDinnerStartEventId = null;
      } else {
        hasSequenceAnomaly = true;
      }
      continue;
    }

    if (canonicalEventType === "punch_out") {
      if (
        currentState !== "en_quart" &&
        currentState !== "en_pause" &&
        currentState !== "en_diner"
      ) {
        hasSequenceAnomaly = true;
      }
      currentState = "termine";
      activeShiftStartEventId = null;
      activePauseStartEventId = null;
      activeDinnerStartEventId = null;
    }
  }

  return {
    currentState,
    activeShiftStartEventId,
    activePauseStartEventId,
    activeDinnerStartEventId,
    hasSequenceAnomaly,
  };
}

/**
 * Une fin automatique en attente n'est pas une sortie employé déjà soumise.
 * Une sortie employé en attente du quart courant bloque un second punch_out.
 * Une arrivée approuvée plus récente, comme un nouveau quart_debut, retire
 * la sortie en attente du quart précédent.
 */
export function findActivePendingPunchOutFromEvents(
  pendingPunchOutEvents: HorodateurPhase1EventRecord[],
  approvedEvents: HorodateurPhase1EventRecord[]
): HorodateurPhase1EventRecord | null {
  const pendingPunchOuts = pendingPunchOutEvents.filter(
    (event) =>
      event.status === "en_attente" &&
      toCanonicalEventType(event.event_type) === "punch_out" &&
      !isAutomaticMissingPendingPunchOut(event)
  );

  if (pendingPunchOuts.length === 0) {
    return null;
  }

  const orderedApproved = sortHorodateurEventsByOccurredAt(approvedEvents);
  const sortedPending = sortHorodateurEventsByOccurredAt(pendingPunchOuts).reverse();

  for (const pending of sortedPending) {
    const pendingAt = getEventOccurredAt(pending);
    if (!pendingAt) {
      continue;
    }

    const pendingWorkDate =
      pending.work_date?.trim() || getLocalWorkDate(pendingAt);
    const pendingMs = new Date(pendingAt).getTime();

    const hasApprovedCloseOnSameDay = orderedApproved.some((event) => {
      if (toCanonicalEventType(event.event_type) !== "punch_out") {
        return false;
      }
      if (!isApprovedHorodateurEventStatus(event.status)) {
        return false;
      }
      const approvedAt = getEventOccurredAt(event);
      if (!approvedAt) {
        return false;
      }
      const approvedWorkDate =
        event.work_date?.trim() || getLocalWorkDate(approvedAt);
      if (approvedWorkDate !== pendingWorkDate) {
        return false;
      }
      return new Date(approvedAt).getTime() >= pendingMs;
    });

    const hasLaterApprovedShiftStart = orderedApproved.some((event) => {
      if (!shouldTreatApprovedEventAsShiftStart(event, orderedApproved)) {
        return false;
      }
      const startAt = getEventOccurredAt(event);
      if (!startAt) {
        return false;
      }
      return new Date(startAt).getTime() > pendingMs;
    });

    if (!hasApprovedCloseOnSameDay && !hasLaterApprovedShiftStart) {
      return pending;
    }
  }

  return null;
}

export function filterEventsForPayrollRecompute(
  events: HorodateurPhase1EventRecord[]
): HorodateurPhase1EventRecord[] {
  return events.filter((event) => isApprovedHorodateurEventStatus(event.status));
}

export function formatPendingPunchOutSubmittedMessage(_occurredAt: string): string {
  return "Votre sortie a été soumise à la direction. Vous pouvez continuer à utiliser l'horodateur.";
}

/**
 * Work date of the currently open approved shift (punch_in without punch_out), if any.
 */
export function resolveActiveOpenShiftWorkDate(
  approvedEvents: HorodateurPhase1EventRecord[]
): string | null {
  const sorted = sortHorodateurEventsByOccurredAt(approvedEvents);
  let activeStart: HorodateurPhase1EventRecord | null = null;

  for (const event of sorted) {
    const canonicalEventType = toCanonicalEventType(event.event_type);
    if (shouldTreatApprovedEventAsShiftStart(event, sorted)) {
      activeStart = event;
      continue;
    }
    if (canonicalEventType === "punch_out") {
      activeStart = null;
    }
  }

  if (!activeStart) {
    return null;
  }

  return (
    activeStart.work_date ??
    getLocalWorkDate(getEventOccurredAt(activeStart) ?? new Date().toISOString())
  );
}

/**
 * Continuation events (out / pause / meal) stay on the open shift work_date so
 * overnight punch-out does not orphan the shift across calendar midnight.
 */
export function resolveOperationalWorkDate(options: {
  eventType: HorodateurPhase1EventRecord["event_type"] | string;
  occurredAt: string;
  approvedEvents: HorodateurPhase1EventRecord[];
}): string {
  const calendarWorkDate = getLocalWorkDate(options.occurredAt);
  const canonical = toCanonicalEventType(
    options.eventType as HorodateurPhase1EventRecord["event_type"]
  );
  if (
    canonical === "punch_in" ||
    canonical === "retroactive_entry" ||
    canonical == null
  ) {
    return calendarWorkDate;
  }
  const openWorkDate = resolveActiveOpenShiftWorkDate(options.approvedEvents);
  if (
    isContinuableOpenShift({
      openWorkDate,
      calendarWorkDate,
      openShiftStartAt: resolveOpenShiftStartAt(options.approvedEvents),
      occurredAt: options.occurredAt,
    })
  ) {
    return openWorkDate as string;
  }
  return calendarWorkDate;
}

export function compareHorodateurExceptionReviewPriority(
  left: { exception_type: string; event_type?: string | null },
  right: { exception_type: string; event_type?: string | null }
): number {
  const rank = (item: { exception_type: string; event_type?: string | null }) => {
    if (item.exception_type === "shift_too_long") {
      return 0;
    }
    const canonical = item.event_type
      ? toCanonicalEventType(
          item.event_type as HorodateurPhase1EventRecord["event_type"]
        )
      : null;
    if (canonical === "punch_out") {
      return 1;
    }
    return 2;
  };

  const leftRank = rank(left);
  const rightRank = rank(right);
  if (leftRank !== rightRank) {
    return leftRank - rightRank;
  }
  return 0;
}
