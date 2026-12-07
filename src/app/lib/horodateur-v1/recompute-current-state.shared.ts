/**
 * État courant du recalcul SQL `recompute_horodateur_current_state`.
 * Le dernier événement retenu fixe l'état. Une fin automatique en attente
 * (`source_kind` automatique ou `actor_role` systeme) est ignorée. Une sortie
 * employé encore en attente ferme le quart. Une arrivée employé en attente
 * reste un événement d'état. Dîner et pause stockés ne comptent que s'ils
 * sont normal ou approuve. Une pause payée (`pausePaid`, défaut vrai comme
 * `coalesce(break_1_paid, true)`) ignore `pause_debut`, `pause_fin` et les
 * alias `break_start`, `pause_start`, `break_end`, `pause_end`. Une pause non
 * payée conserve le mapping. Ignorer une pause ne l'approuve pas. Un refus
 * est ignoré. L'ordre suit
 * coalesce(occurred_at, event_time). Une correction manuelle, y compris le
 * type stocké `correction`, ne devient pas l'état. Les types anglais gardent la règle précédente, y compris un
 * `clock_out` en attente.
 */

import type { RecomputeShiftBoundStatus } from "./recompute-shift-bounds.shared";

export type RecomputeCurrentStateKind =
  | "hors_quart"
  | "en_quart"
  | "en_pause"
  | "en_diner"
  | "termine";

export type RecomputeCurrentStateEvent = {
  eventType: string;
  status: RecomputeShiftBoundStatus;
  occurredAt?: string | null;
  eventTime?: string | null;
  createdAt?: string | null;
  id?: string | null;
  sourceKind?: string | null;
  actorRole?: string | null;
  isManualCorrection?: boolean;
};

export type RecomputeCurrentStateSummary = {
  currentState: RecomputeCurrentStateKind;
  lastEventType: string | null;
};

const APPROVED_STATUSES = new Set<RecomputeShiftBoundStatus>(["normal", "approuve"]);
const APPROVED_ONLY_EVENT_TYPES = new Set([
  "dinner_debut",
  "dinner_fin",
  "pause_debut",
  "pause_fin",
]);
const PAID_PAUSE_EVENT_TYPES = new Set([
  "break_start",
  "pause_start",
  "pause_debut",
  "break_end",
  "pause_end",
  "pause_fin",
]);

function timestampMs(value: string | null | undefined) {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function canonicalOccurredAt(event: RecomputeCurrentStateEvent) {
  return event.occurredAt ?? event.eventTime ?? null;
}

function isStateBearing(event: RecomputeCurrentStateEvent, pausePaid: boolean) {
  if (event.status === "refuse") return false;
  if (event.eventType === "manual_correction" || event.eventType === "correction") {
    return false;
  }
  if (event.isManualCorrection === true) return false;
  if (pausePaid && PAID_PAUSE_EVENT_TYPES.has(event.eventType)) return false;
  if (
    APPROVED_ONLY_EVENT_TYPES.has(event.eventType) &&
    !APPROVED_STATUSES.has(event.status)
  ) {
    return false;
  }
  if (isAutomaticMissingPendingPunchOut(event)) return false;
  if (isAutomaticMissingPendingPunchIn(event)) return false;
  return true;
}

/**
 * Placeholder créé par l'escalade des punchs manquants. Il reste en attente.
 * Ce n'est pas un pointage employé soumis, et il ne doit ni fermer le quart
 * ni plafonner le temps provisoire.
 */
export function isAutomaticMissingPendingEvent(event: {
  status?: string | null;
  sourceKind?: string | null;
  source_kind?: string | null;
  actorRole?: string | null;
  actor_role?: string | null;
}) {
  if (event.status !== "en_attente") return false;
  const sourceKind = event.sourceKind ?? event.source_kind ?? "";
  const actorRole = event.actorRole ?? event.actor_role ?? "";
  return sourceKind === "automatique" || actorRole === "systeme";
}

export function isAutomaticMissingPendingPunchOut(event: {
  eventType?: string | null;
  event_type?: string | null;
  status?: string | null;
  sourceKind?: string | null;
  source_kind?: string | null;
  actorRole?: string | null;
  actor_role?: string | null;
}) {
  const eventType = event.eventType ?? event.event_type ?? "";
  const isPunchOut = eventType === "quart_fin" || eventType === "punch_out";
  if (!isPunchOut) return false;
  return isAutomaticMissingPendingEvent(event);
}

/** Une arrivée automatique non approuvée ne doit pas ouvrir le quart. */
export function isAutomaticMissingPendingPunchIn(event: {
  eventType?: string | null;
  event_type?: string | null;
  status?: string | null;
  sourceKind?: string | null;
  source_kind?: string | null;
  actorRole?: string | null;
  actor_role?: string | null;
}) {
  const eventType = event.eventType ?? event.event_type ?? "";
  const isPunchIn = eventType === "quart_debut" || eventType === "punch_in";
  if (!isPunchIn) return false;
  return isAutomaticMissingPendingEvent(event);
}

function stateFromEventType(eventType: string): RecomputeCurrentStateKind {
  if (
    eventType === "clock_in" ||
    eventType === "shift_start" ||
    eventType === "quart_debut" ||
    eventType === "punch_in" ||
    eventType === "break_end" ||
    eventType === "pause_end" ||
    eventType === "pause_fin" ||
    eventType === "lunch_end" ||
    eventType === "diner_end" ||
    eventType === "dinner_end" ||
    eventType === "dinner_fin"
  ) {
    return "en_quart";
  }
  if (
    eventType === "break_start" ||
    eventType === "pause_start" ||
    eventType === "pause_debut"
  ) {
    return "en_pause";
  }
  if (
    eventType === "lunch_start" ||
    eventType === "diner_start" ||
    eventType === "dinner_start" ||
    eventType === "dinner_debut"
  ) {
    return "en_diner";
  }
  if (
    eventType === "clock_out" ||
    eventType === "shift_end" ||
    eventType === "quart_fin" ||
    eventType === "punch_out"
  ) {
    return "termine";
  }
  return "hors_quart";
}

const DETERMINING_EXIT_EVENT_TYPES = new Set([
  "quart_fin",
  "punch_out",
  "clock_out",
  "shift_end",
]);

function displayEventOccurredAt(event: {
  occurredAt?: string | null;
  occurred_at?: string | null;
  eventTime?: string | null;
  event_time?: string | null;
}) {
  return event.occurredAt ?? event.occurred_at ?? event.eventTime ?? event.event_time ?? null;
}

/**
 * Libellé du dernier événement. Un placeholder automatique en attente n'est
 * jamais l'événement déterminant. Sur un quart terminé, la sortie employé
 * approuvée reste déterminante même si un dîner automatique est plus tardif.
 * Cette sélection ne change pas le statut des événements.
 */
export function selectDeterminingDisplayEvent<
  T extends {
    eventType?: string | null;
    event_type?: string | null;
    status?: string | null;
    occurredAt?: string | null;
    occurred_at?: string | null;
    eventTime?: string | null;
    event_time?: string | null;
    sourceKind?: string | null;
    source_kind?: string | null;
    actorRole?: string | null;
    actor_role?: string | null;
  },
>(events: T[], options: { shiftClosed: boolean }): T | null {
  const ordered = events
    .filter((event) => displayEventOccurredAt(event))
    .slice()
    .sort((left, right) => {
      const leftMs = Date.parse(displayEventOccurredAt(left) ?? "");
      const rightMs = Date.parse(displayEventOccurredAt(right) ?? "");
      return leftMs - rightMs;
    });

  if (options.shiftClosed) {
    const realExit = ordered.filter((event) => {
      const eventType = event.eventType ?? event.event_type ?? "";
      const status = event.status ?? "";
      return (
        DETERMINING_EXIT_EVENT_TYPES.has(eventType) &&
        (status === "normal" || status === "approuve") &&
        !isAutomaticMissingPendingEvent(event)
      );
    });
    if (realExit.length > 0) {
      return realExit[realExit.length - 1];
    }
  }

  const confirmed = ordered.filter(
    (event) => event.status !== "refuse" && !isAutomaticMissingPendingEvent(event)
  );
  return confirmed.length > 0 ? confirmed[confirmed.length - 1] : null;
}

function compareLatest(left: RecomputeCurrentStateEvent, right: RecomputeCurrentStateEvent) {
  const leftTime = timestampMs(canonicalOccurredAt(left));
  const rightTime = timestampMs(canonicalOccurredAt(right));
  if (leftTime == null && rightTime != null) return 1;
  if (leftTime != null && rightTime == null) return -1;
  if (leftTime != null && rightTime != null && leftTime !== rightTime) {
    return rightTime - leftTime;
  }

  const leftCreated = timestampMs(left.createdAt);
  const rightCreated = timestampMs(right.createdAt);
  if (leftCreated == null && rightCreated != null) return 1;
  if (leftCreated != null && rightCreated == null) return -1;
  if (leftCreated != null && rightCreated != null && leftCreated !== rightCreated) {
    return rightCreated - leftCreated;
  }

  return String(right.id ?? "").localeCompare(String(left.id ?? ""));
}

export function resolveRecomputeCurrentState(
  events: RecomputeCurrentStateEvent[],
  flags?: { pausePaid?: boolean }
): RecomputeCurrentStateSummary {
  const pausePaid = flags?.pausePaid !== false;
  const latest = events.filter((event) => isStateBearing(event, pausePaid)).sort(compareLatest)[0] ?? null;
  if (!latest) {
    return { currentState: "hors_quart", lastEventType: null };
  }
  return {
    currentState: stateFromEventType(latest.eventType),
    lastEventType: latest.eventType,
  };
}
