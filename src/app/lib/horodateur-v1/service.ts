import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  dualWriteHorodateurExceptionCreated,
  findOpenAppAlertIdByDedupeKey,
  getChauffeurCompanyKey,
  logNotificationFailureAppAlert,
  markHorodateurExceptionAppAlertHandled,
  recordDeliveriesFromHorodateurDirectionNotify,
} from "@/app/lib/app-alerts-dual-write.server";
import { getCompanyLabel, type AccountRequestCompany } from "@/app/lib/account-requests.shared";
import { resolveOpenShiftSafetyCapForDisplay } from "@/app/lib/employee-punch-guidance.shared";
import {
  notifyDirectionOfHorodateurException,
  notifyEmployeeExpectedPunchSms,
  notifyEmployeeHorodateurExceptionDecision,
  notifyEmployeeHorodateurPunchSms,
  notifyHorodateurLateness,
  notifyHorodateurLatenessDigest,
} from "@/app/lib/notifications";
import {
  composeStaffRetroCorrectionNote,
  formatStaffRetroCorrectionDetails,
  isStaffRetroCorrectionException,
  isStaffRetroCorrectionEventNote,
  STAFF_RETRO_CORRECTION_REASON_LABEL,
} from "@/app/lib/horodateur-retro-correction.shared";
import {
  computeShiftPayableMinutes,
  officialElapsedMinutes,
  resolveApprovedExceptionPayableMinutes,
} from "@/app/lib/horodateur-v1/shift-payable.shared";
import {
  evaluateResolvedEmployeePunchProfile,
  paidOperationalPunchBlock,
  shouldIgnorePaidOperationalEvent,
} from "@/app/lib/horodateur-v1/employee-punch-eligibility.shared";
import {
  appendSmsDeclaration,
  formatAutoMissingExpectedPunchDetails,
  countsAsRealExpectedPunch,
  expectedPunchRequiresMorningPunchIn,
  HORODATEUR_DEFAULT_LATENESS_TOLERANCE_MINUTES,
  HORODATEUR_DIRECTION_ABSENCE_ALERT_MINUTES,
  hasRealMorningPunchInForWorkDay,
  isAutoMissingExpectedPunchException,
  MISSING_EXPECTED_PUNCH_PRIORITY_REASON_LABEL,
  MISSING_EXPECTED_PUNCH_REASON_LABEL,
  parseAutoMissingExpectedPunchMarker,
  resolveAutoMissingExceptionThresholdMinutes,
  resolveMissingPunchEscalationMinutes,
  type AutoMissingExpectedPunchEventType,
} from "@/app/lib/horodateur-expected-punch-missing.shared";
import { isInteractivePunchEvent } from "@/app/lib/horodateur-premium-2027/interactive-choices.shared";
import {
  listNotificationEmployees,
  loadNotificationCenter,
} from "@/app/lib/horodateur-premium-2027/notification-center.server";
import {
  categoryForPunchEvent,
  defaultNotificationCenterConfig,
  HORORA_SMS_CATCHUP_MAX_MINUTES,
  isQuietHour,
  minutesAfterScheduled,
  resolveEffectiveAlert,
} from "@/app/lib/horodateur-premium-2027/notification-policy.shared";
import {
  createSmsActionLink,
  hasSmsReminderStop,
  loadSmsDeclarationLine,
} from "@/app/lib/horodateur-premium-2027/sms-action.server";
import type { AppRole } from "@/app/lib/auth/roles";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";
import { normalizePhoneToTwilioE164 } from "@/app/lib/timeclock-api.shared";
import {
  attachShiftToException,
  countPendingExceptionsForEmployee,
  getCurrentStateByEmployeeId,
  getDirectionAlertConfig,
  getEmployeeByAuthUserId,
  getEmployeeById,
  getEmployeeByIdForOrganization,
  getEventById,
  getExceptionById,
  getExceptionByIdForOrganization,
  getLatenessNotification,
  getShiftByEmployeeAndWorkDate,
  insertEvent,
  insertException,
  listActiveEmployees,
  listDirectionAlertRecipients,
  listEventsForEmployee,
  listExceptionsForEmployeeWorkDate,
  listExceptionsForShift,
  listPendingExceptions,
  listPendingExceptionOrganizationIds,
  listShiftsForEmployeeWeek,
  hasExpectedPunchSmsNotificationLog,
  updateEventOccurredAt,
  updateEventReviewStatus,
  updateExceptionEscalationFields,
  updateExceptionNotificationStatus,
  updateExceptionReview,
  upsertDirectionAlertConfig,
  upsertCurrentState,
  upsertLatenessNotification,
  upsertShift,
  insertHorodateurSmsAlertLog,
} from "./repository";
import {
  profileForScheduleValidation,
  resolveEffectiveHorodateurScheduleForDate,
  type HorodateurEffectiveScheduleForDate,
} from "./effective-schedule.server";
import { resolveHorodateurAlertScheduleContext } from "./horodateur-alert-schedule.server";
import { hasAnyActiveHorodateurWeeklyScheduleDay } from "./horodateur-alert-schedule.shared";
import {
  compareHorodateurExceptionReviewPriority,
  computeStateFromEventTimeline,
  findActivePendingPunchOutFromEvents,
  formatPendingPunchOutSubmittedMessage,
  hasCalendarDayOpenPunch,
  isCalendarDayPunchIn,
  isStaleCompletedShift,
  resolveActiveOpenShiftWorkDate,
  resolveLivePreferredOperationalState,
  resolveOperationalWorkDate,
} from "./operational-state.shared";
import {
  isAutomaticMissingPendingEvent,
  isAutomaticMissingPendingPunchIn,
  isAutomaticMissingPendingPunchOut,
  selectDeterminingDisplayEvent,
} from "./recompute-current-state.shared";
import {
  isUrgentHorodateurIncident,
  shouldGrandfatherHistoricalAlert,
  shouldSendHorodateurChannel,
} from "./horodateur-alert-dedup.shared";
import {
  evaluateHorodateurOperationalWrite,
  readHorodateurMaintenanceLock,
} from "./horodateur-exception-guard.shared";
import { isDuplicatePunchWithinWindow } from "./punch-confirmation.shared";
import { evaluatePunchInDayAuthorization } from "./punch-schedule-gate.shared";
import {
  classifyEventPhase1,
  computeOpenShiftElapsedMinutes,
  computeOpenShiftSafetyCapAt,
  diffMinutes,
  getEventOccurredAt,
  getLastApprovedEvent,
  getLocalWorkDate,
  getMinutesSinceLocalMidnight,
  getWeekStartDate,
  HORODATEUR_PHASE1_WEEKLY_TARGET_HOURS,
  isApprovedHorodateurEventStatus,
  isEmployeeLateForScheduledShiftStart,
  isOpenShiftBeyondSafetyLimit,
  isWithinScheduledWindowForEmployee,
  isContinuableOpenShift,
  resolveCompanyContextForShift,
  resolveInitialCurrentState,
  resolveLiveAccrualEndIso,
  resolveOpenShiftStartAt,
  resolvePayableWorkSegmentStartAt,
  resolveShiftStatus,
  shouldTreatApprovedEventAsShiftStart,
  toCanonicalEventType,
} from "./rules";
import {
  HorodateurPhase1Error,
} from "./types";
import type {
  HorodateurDirectionAlertConfigRecord,
  HorodateurPhase1CreatePunchResult,
  HorodateurPhase1CurrentStateRecord,
  HorodateurPhase1DirectionLiveRow,
  HorodateurPhase1DirectionPendingExceptionAlert,
  HorodateurPhase1EmployeeDashboardSnapshot,
  HorodateurPhase1EmployeeProfile,
  HorodateurPhase1EventRecord,
  HorodateurPhase1ExceptionRecord,
  HorodateurPhase1ExceptionType,
  HorodateurPhase1InsertEventInput,
  HorodateurPhase1LatenessContext,
  HorodateurPhase1ShiftRecord,
  HorodateurPhase1StateKind,
  HorodateurPhase1EventType,
  HorodateurPhase1Classification,
  HorodateurPhase1TodayTimeDisplay,
  HorodateurPendingPunchOutSnapshot,
} from "./types";

const HORODATEUR_PUNCH_SMS_SKIP_EVENT_TYPES = new Set<HorodateurPhase1EventType>([
  "correction",
  "exception",
  "anomalie",
]);

const HORODATEUR_PUNCH_SMS_LABELS: Partial<
  Record<HorodateurPhase1EventType, string>
> = {
  quart_debut: "Debut de quart",
  quart_fin: "Fin de quart",
  pause_debut: "Debut de pause",
  pause_fin: "Fin de pause",
  dinner_debut: "Debut de diner",
  dinner_fin: "Fin de diner",
  sortie_depart: "Depart terrain",
  sortie_retour: "Retour terrain",
};

/** Preferences Alertes SMS (chauffeurs.sms_alert_*) : direction et SMS personnel utilisent les memes cases. */
function employeeWantsPunchSmsForEvent(
  employee: HorodateurPhase1EmployeeProfile,
  eventType: HorodateurPhase1EventType
) {
  switch (eventType) {
    case "quart_debut":
      return employee.smsAlertQuartDebut;
    case "quart_fin":
      return employee.smsAlertQuartFin;
    case "pause_debut":
      return employee.smsAlertPauseDebut;
    case "pause_fin":
      return employee.smsAlertPauseFin;
    case "dinner_debut":
      return employee.smsAlertDinnerDebut;
    case "dinner_fin":
      return employee.smsAlertDinnerFin;
    case "sortie_depart":
      return employee.smsAlertDepartTerrain || employee.smsAlertSortie;
    case "sortie_retour":
      return employee.smsAlertArriveeTerrain || employee.smsAlertRetour;
    default:
      return false;
  }
}

async function maybeNotifyDirectionOfHorodateurPunch(options: {
  employee: HorodateurPhase1EmployeeProfile;
  event: HorodateurPhase1EventRecord;
  exception: HorodateurPhase1ExceptionRecord | null;
  actorUserId: string;
}) {
  const eventType = options.event.event_type;
  const canonicalType = toCanonicalEventType(eventType);
  const logBase = {
    eventId: options.event.id,
    eventType,
    canonicalType,
    employeeId: options.employee.employeeId,
  };

  console.info("[horodateur-punch-direction-debug] event_received", logBase);

  if (options.exception) {
    console.info("[horodateur-punch-direction-debug] blocked", {
      ...logBase,
      blockedBy: "pending_exception_duplicate",
      directionAlertEnabled: false,
      resendAttempted: false,
      resendResult: "not_applicable_for_punch_event",
      smsAttempted: false,
      smsResult: "skipped",
    });
    return;
  }

  if (HORODATEUR_PUNCH_SMS_SKIP_EVENT_TYPES.has(eventType)) {
    console.info("[horodateur-punch-direction-debug] blocked", {
      ...logBase,
      blockedBy: "skip_event_category",
      directionAlertEnabled: false,
      resendAttempted: false,
      resendResult: "not_applicable_for_punch_event",
      smsAttempted: false,
      smsResult: "skipped",
    });
    return;
  }

  if (!options.employee.alertSmsEnabled) {
    console.info("[horodateur-punch-direction-debug] blocked", {
      ...logBase,
      blockedBy: "employee_alert_sms_disabled",
      directionAlertEnabled: false,
      resendAttempted: false,
      resendResult: "not_applicable_for_punch_event",
      smsAttempted: false,
      smsResult: "skipped",
    });
    return;
  }

  if (!employeeWantsPunchSmsForEvent(options.employee, eventType)) {
    console.info("[horodateur-punch-direction-debug] blocked", {
      ...logBase,
      blockedBy: "per_event_sms_disabled",
      directionAlertEnabled: false,
      resendAttempted: false,
      resendResult: "not_applicable_for_punch_event",
      smsAttempted: false,
      smsResult: "skipped",
    });
    return;
  }

  const label = HORODATEUR_PUNCH_SMS_LABELS[eventType];
  if (!label) {
    console.info("[horodateur-punch-direction-debug] blocked", {
      ...logBase,
      blockedBy: "missing_event_label",
      directionAlertEnabled: false,
      resendAttempted: false,
      resendResult: "not_applicable_for_punch_event",
      smsAttempted: false,
      smsResult: "skipped",
    });
    return;
  }

  const config = await getHorodateurDirectionAlertConfig();
  const recipients = await resolveDirectionRecipients(config);
  const directionAlertEnabled = Boolean(config.sms_enabled);

  console.info("[horodateur-punch-direction-debug] recipients_resolved", {
    ...logBase,
    directionAlertEnabled,
    directionEmailRecipientsFound: recipients.directionEmails.length,
    directionSmsRecipientsFound: recipients.directionSmsNumbers.length,
    resendAttempted: false,
    resendResult: "not_applicable_for_punch_event",
  });

  if (!config.sms_enabled) {
    console.warn("[horodateur-punch-direction-debug] blocked", {
      ...logBase,
      blockedBy: "direction_config_sms_disabled",
      directionAlertEnabled,
      directionSmsRecipientsFound: recipients.directionSmsNumbers.length,
      resendAttempted: false,
      resendResult: "not_applicable_for_punch_event",
      smsAttempted: false,
      smsResult: "skipped",
    });
    return;
  }

  console.info("[horodateur-punch-direction-debug] blocked", {
    ...logBase,
    blockedBy: "normal_punch_not_urgent",
    directionAlertEnabled,
    directionSmsRecipientsFound: recipients.directionSmsNumbers.length,
    resendAttempted: false,
    resendResult: "not_applicable_for_punch_event",
    smsAttempted: false,
    smsResult: "skipped",
  });
}

/** SMS personnel : telephone de la fiche employe uniquement, independant de horodateur_direction_alert_config.sms_enabled. */
async function maybeNotifyEmployeeOfHorodateurPunch(options: {
  employee: HorodateurPhase1EmployeeProfile;
  event: HorodateurPhase1EventRecord;
  exception: HorodateurPhase1ExceptionRecord | null;
  actorUserId: string;
}) {
  if (options.exception) {
    console.info("[horodateur-employee-sms] skip_pending_exception", {
      eventId: options.event.id,
    });
    return;
  }

  const eventType = options.event.event_type;

  if (HORODATEUR_PUNCH_SMS_SKIP_EVENT_TYPES.has(eventType)) {
    return;
  }

  if (
    options.employee.pausePaid &&
    (eventType === "pause_debut" || eventType === "pause_fin")
  ) {
    console.info("[horodateur-employee-sms] skip_paid_break", {
      eventId: options.event.id,
      eventType,
      employeeId: options.employee.employeeId,
    });
    return;
  }

  const label = HORODATEUR_PUNCH_SMS_LABELS[eventType];
  if (!label) {
    return;
  }

  const preferenceEnabled =
    options.employee.alertSmsEnabled !== false &&
    employeeWantsPunchSmsForEvent(options.employee, eventType);

  const phonePresent = Boolean(
    normalizePhoneToTwilioE164(options.employee.phoneNumber)
  );
  const punchOccurredAt = getEventOccurredAt(options.event);
  const punchWriteGuard = await blockHorodateurOperationalWrite({
    organizationId: options.employee.organizationId,
    incidentWorkDate:
      options.event.work_date?.trim() ||
      (punchOccurredAt ? getLocalWorkDate(punchOccurredAt) : null),
    incidentAtIso: punchOccurredAt,
  });
  if (!punchWriteGuard.allowed) {
    return;
  }

  try {
    const smsResult = await notifyEmployeeHorodateurPunchSms({
      employeeId: options.employee.employeeId,
      employeeName: options.employee.fullName,
      phoneRaw: options.employee.phoneNumber,
      eventType,
      eventLabelFr: label,
      occurredAt: getEventOccurredAt(options.event),
      company: options.employee.primaryCompany,
      preferenceEnabled,
    });

    const sentAt = new Date().toISOString();
    await insertHorodateurSmsAlertLog({
      userId: options.actorUserId,
      chauffeurId: options.employee.employeeId,
      companyContext: options.employee.primaryCompany,
      alertType: `horodateur_punch_employee:${eventType}`,
      message: label,
      status: smsResult.sent ? "sent" : "failed",
      relatedTable: "horodateur_events",
      relatedId: options.event.id,
      metadata: {
        sms_target_type: "employee",
        employee_id: options.employee.employeeId,
        event_type: eventType,
        phone_present: phonePresent,
        preference_enabled: preferenceEnabled,
        sms_sent: smsResult.sent,
        sms_skipped: smsResult.skipped,
        reason: smsResult.reason,
      },
      sentAt: smsResult.sent ? sentAt : null,
    });
  } catch (error) {
    console.error("[horodateur-employee-sms] unexpected_failure", {
      employee_id: options.employee.employeeId,
      eventId: options.event.id,
      errorMessage: error instanceof Error ? error.message : String(error),
    });
  }
}
const TORONTO_TIMEZONE = "America/Toronto";
const SHIFT_RECOMPUTE_DEFAULT_MAX_BREAK_MINUTES = 120;
const SHIFT_RECOMPUTE_DEFAULT_MAX_MEAL_MINUTES = 180;

function throwIfEmployeePunchIneligible(input: {
  present: boolean;
  active: boolean;
  organizationId: string | null | undefined;
  organizationCompanyId: string | null | undefined;
  primaryCompany: string | null | undefined;
  requireTenantKeys?: boolean;
}) {
  const result = evaluateResolvedEmployeePunchProfile(input);
  if (!result.ok) {
    throw new HorodateurPhase1Error(result.message, {
      code: result.code,
      status: result.status,
    });
  }
}

function ensureEmployeeActive(employee: HorodateurPhase1EmployeeProfile) {
  throwIfEmployeePunchIneligible({
    present: true,
    active: employee.active,
    organizationId: employee.organizationId,
    organizationCompanyId: employee.organizationCompanyId,
    primaryCompany: employee.primaryCompany,
    requireTenantKeys: false,
  });
}

function requireCompanyContext(
  companyContext: AccountRequestCompany | null | undefined,
  employee: HorodateurPhase1EmployeeProfile
) {
  const resolved = companyContext ?? employee.primaryCompany;

  if (!resolved) {
    throw new HorodateurPhase1Error(
      "Aucune compagnie principale n est definie pour cet employe.",
      {
        code: "missing_company_context",
        status: 409,
      }
    );
  }

  return resolved;
}

function requireEmployeeAuthUserId(employee: HorodateurPhase1EmployeeProfile) {
  if (!employee.authUserId) {
    throw new HorodateurPhase1Error(
      "Le chauffeur selectionne n a pas de compte lie (auth_user_id manquant).",
      {
        code: "employee_auth_user_missing",
        status: 409,
      }
    );
  }

  return employee.authUserId;
}

function normalizeConfigList(values: string[] | null | undefined) {
  return Array.from(
    new Set(
      (values ?? [])
        .map((item) => String(item ?? "").trim())
        .filter(Boolean)
    )
  );
}

function parseEnvList(rawValue: string | undefined) {
  return normalizeConfigList((rawValue ?? "").split(","));
}

async function resolveDirectionRecipients(config: HorodateurDirectionAlertConfigRecord) {
  const employeeRecipients = await listDirectionAlertRecipients();
  const directionEmails = normalizeConfigList([
    ...config.direction_emails,
    ...employeeRecipients
      .filter((item) => item.alertEmailEnabled)
      .map((item) => item.email ?? ""),
  ]);
  const directionSmsNumbers = normalizeConfigList([
    ...config.direction_sms_numbers,
    ...employeeRecipients
      .filter((item) => item.alertSmsEnabled)
      .map((item) => item.phoneNumber ?? ""),
  ]);

  return {
    directionEmails,
    directionSmsNumbers,
  };
}

/** shortOffset peut donner "GMT-4" → "-4" ; `Date` exige un décalage ±HH:mm. */
function normalizeIsoTimezoneOffset(raw: string): string {
  const s = raw.trim();
  const m = s.match(/^([+-])(\d{1,2})(?::(\d{2}))?$/);
  if (!m) {
    return "-04:00";
  }
  const sign = m[1];
  const hh = m[2].padStart(2, "0");
  const mm = (m[3] ?? "00").padStart(2, "0");
  return `${sign}${hh}:${mm}`;
}

function formatDatePartsInToronto(value: Date) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: TORONTO_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZoneName: "shortOffset",
  });

  const parts = formatter.formatToParts(value);
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour,
    minute: map.minute,
    second: map.second,
    offset: normalizeIsoTimezoneOffset(
      map.timeZoneName?.replace("GMT", "").trim() || "-04:00"
    ),
  };
}

function getTorontoCurrentMinutes(now = new Date()) {
  const parts = formatDatePartsInToronto(now);
  return Number(parts.hour) * 60 + Number(parts.minute);
}

function buildTorontoTimestamp(workDate: string, timeValue: string, now = new Date()) {
  const normalizedTime = timeValue.length === 5 ? `${timeValue}:00` : timeValue;
  const { offset } = formatDatePartsInToronto(now);
  return `${workDate}T${normalizedTime}${offset}`;
}

function getTodayWorkDateAndDay(now = new Date()) {
  const parts = formatDatePartsInToronto(now);
  const workDate = `${parts.year}-${parts.month}-${parts.day}`;
  const weekday = new Intl.DateTimeFormat("fr-CA", {
    timeZone: TORONTO_TIMEZONE,
    weekday: "long",
  }).format(now);

  return {
    workDate,
    weekday: weekday.toLowerCase(),
  };
}

function getScheduledStartMinutes(scheduleStart: string) {
  const [hours, minutes] = scheduleStart.split(":").map((item) => Number.parseInt(item, 10));

  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return null;
  }

  return hours * 60 + minutes;
}

type ExpectedPunchEventType = AutoMissingExpectedPunchEventType;

type ExpectedPunchScheduleItem = {
  eventType: ExpectedPunchEventType;
  scheduledMinutes: number;
  scheduledLabel: string;
};

function formatMinutesLabel(minutes: number) {
  const h = Math.floor(minutes / 60)
    .toString()
    .padStart(2, "0");
  const m = Math.floor(minutes % 60)
    .toString()
    .padStart(2, "0");
  return `${h}:${m}`;
}

function weekdayFrToWeeklyDayKey(
  weekday: string
): keyof NonNullable<HorodateurPhase1EmployeeProfile["weeklyScheduleConfig"]>["days"] | null {
  switch (weekday) {
    case "lundi":
      return "monday";
    case "mardi":
      return "tuesday";
    case "mercredi":
      return "wednesday";
    case "jeudi":
      return "thursday";
    case "vendredi":
      return "friday";
    case "samedi":
      return "saturday";
    case "dimanche":
      return "sunday";
    default:
      return null;
  }
}

function resolveExpectedPunchDelayMinutes(
  eventType: ExpectedPunchEventType,
  escalation: ReturnType<typeof resolveMissingPunchEscalationMinutes>
) {
  if (eventType === "quart_debut") {
    return HORODATEUR_DIRECTION_ABSENCE_ALERT_MINUTES;
  }

  return Math.max(0, escalation.reminderMinutes);
}

export function resolveExpectedPunchScheduleItems(options: {
  employee: HorodateurPhase1EmployeeProfile;
  weekdayFr: string;
}) {
  const expected: ExpectedPunchScheduleItem[] = [];

  if (!options.employee.scheduleActive) {
    return expected;
  }

  const weekly = options.employee.weeklyScheduleConfig;
  const weekdayKey = weekdayFrToWeeklyDayKey(options.weekdayFr);

  if (weekly && !hasAnyActiveHorodateurWeeklyScheduleDay(weekly)) {
    return expected;
  }

  if (weekly && weekdayKey) {
    const day = weekly.days[weekdayKey];
    if (!day?.active) {
      return expected;
    }

    const shiftStart = getScheduledStartMinutes(day.start);
    if (shiftStart != null) {
      expected.push({
        eventType: "quart_debut",
        scheduledMinutes: shiftStart,
        scheduledLabel: formatMinutesLabel(shiftStart),
      });
    }

    // Pause payée : pas de créneaux « pause_debut / pause_fin » pour les rappels SMS
    // (les pointages pause restent possibles côté métier si besoin).
    if (day.breakAm.enabled && !options.employee.pausePaid) {
      const pauseStart = getScheduledStartMinutes(day.breakAm.time);
      if (pauseStart != null) {
        expected.push({
          eventType: "pause_debut",
          scheduledMinutes: pauseStart,
          scheduledLabel: formatMinutesLabel(pauseStart),
        });
        const pauseEnd = pauseStart + Math.max(0, day.breakAm.minutes);
        expected.push({
          eventType: "pause_fin",
          scheduledMinutes: pauseEnd,
          scheduledLabel: formatMinutesLabel(pauseEnd),
        });
      }
    }

    if (day.breakPm.enabled && !options.employee.pausePaid) {
      const pauseStart = getScheduledStartMinutes(day.breakPm.time);
      if (pauseStart != null) {
        expected.push({
          eventType: "pause_debut",
          scheduledMinutes: pauseStart,
          scheduledLabel: formatMinutesLabel(pauseStart),
        });
        const pauseEnd = pauseStart + Math.max(0, day.breakPm.minutes);
        expected.push({
          eventType: "pause_fin",
          scheduledMinutes: pauseEnd,
          scheduledLabel: formatMinutesLabel(pauseEnd),
        });
      }
    }

    if (day.lunch.enabled) {
      const dinnerStart = getScheduledStartMinutes(day.lunch.time);
      if (dinnerStart != null) {
        expected.push({
          eventType: "dinner_debut",
          scheduledMinutes: dinnerStart,
          scheduledLabel: formatMinutesLabel(dinnerStart),
        });
        const dinnerEnd = dinnerStart + Math.max(0, day.lunch.minutes);
        expected.push({
          eventType: "dinner_fin",
          scheduledMinutes: dinnerEnd,
          scheduledLabel: formatMinutesLabel(dinnerEnd),
        });
      }
    }

    const shiftEnd = getScheduledStartMinutes(day.end);
    if (shiftEnd != null) {
      expected.push({
        eventType: "quart_fin",
        scheduledMinutes: shiftEnd,
        scheduledLabel: formatMinutesLabel(shiftEnd),
      });
    }

    return expected;
  }

  const shiftStart = options.employee.scheduleStart
    ? getScheduledStartMinutes(options.employee.scheduleStart)
    : null;
  const shiftEnd = options.employee.scheduleEnd
    ? getScheduledStartMinutes(options.employee.scheduleEnd)
    : null;

  if (shiftStart != null) {
    expected.push({
      eventType: "quart_debut",
      scheduledMinutes: shiftStart,
      scheduledLabel: formatMinutesLabel(shiftStart),
    });
  }

  if (shiftEnd != null) {
    expected.push({
      eventType: "quart_fin",
      scheduledMinutes: shiftEnd,
      scheduledLabel: formatMinutesLabel(shiftEnd),
    });
  }

  return expected;
}

export async function getHorodateurDirectionAlertConfig(): Promise<HorodateurDirectionAlertConfigRecord> {
  const storedConfig = await getDirectionAlertConfig();

  if (storedConfig) {
    return {
      ...storedConfig,
      direction_emails: normalizeConfigList(storedConfig.direction_emails),
      direction_sms_numbers: normalizeConfigList(storedConfig.direction_sms_numbers),
    };
  }

  const directionEmails = parseEnvList(process.env.DIRECTION_ALERT_EMAILS);
  const directionSmsNumbers = parseEnvList(
    process.env.DIRECTION_ALERT_SMS_NUMBERS ?? process.env.DIRECTION_ALERT_PHONES
  );

  return {
    config_key: "default",
    email_enabled: true,
    sms_enabled: directionSmsNumbers.length > 0,
    reminder_delay_minutes: 5,
    direction_emails: directionEmails,
    direction_sms_numbers: directionSmsNumbers,
  };
}

export async function saveHorodateurDirectionAlertConfig(input: {
  emailEnabled: boolean;
  smsEnabled: boolean;
  reminderDelayMinutes: number;
  directionEmails: string[];
  directionSmsNumbers: string[];
}) {
  return upsertDirectionAlertConfig({
    email_enabled: input.emailEnabled,
    sms_enabled: input.smsEnabled,
    reminder_delay_minutes: Math.max(5, Math.floor(input.reminderDelayMinutes || 0)),
    direction_emails: normalizeConfigList(input.directionEmails),
    direction_sms_numbers: normalizeConfigList(input.directionSmsNumbers),
  });
}

export async function resolveEmployeeByAuthUserId(
  authUserId: string,
  options?: { organizationId?: string | null }
) {
  const employee = await getEmployeeByAuthUserId(authUserId, {
    organizationId: options?.organizationId,
  });

  throwIfEmployeePunchIneligible({
    present: Boolean(employee),
    active: employee?.active ?? false,
    organizationId: employee?.organizationId,
    organizationCompanyId: employee?.organizationCompanyId,
    primaryCompany: employee?.primaryCompany,
    requireTenantKeys: true,
  });

  return employee as HorodateurPhase1EmployeeProfile;
}

async function resolveEmployeeById(employeeId: number) {
  const employee = await getEmployeeById(employeeId);

  if (!employee) {
    throw new HorodateurPhase1Error("Employe introuvable.", {
      code: "employee_not_found",
      status: 404,
    });
  }

  ensureEmployeeActive(employee);
  return employee;
}

async function resolveEmployeeByIdForOrganization(
  employeeId: number,
  organizationId: string
) {
  const employee = await getEmployeeByIdForOrganization(employeeId, organizationId);

  if (!employee) {
    throw new HorodateurPhase1Error("Employe introuvable.", {
      code: "employee_not_found",
      status: 404,
    });
  }

  ensureEmployeeActive(employee);
  return employee;
}

/**
 * Pause payée : aucun mouvement break_start / break_end (employé ni direction, flux normal).
 * Refus avant insert — pas d’exception, pas d’alerte, pas de recompute.
 */
function assertNoPaidBreakOperationalPunch(
  employee: HorodateurPhase1EmployeeProfile,
  eventType: HorodateurPhase1InsertEventInput["eventType"]
) {
  const blocked = paidOperationalPunchBlock(
    employee,
    toCanonicalEventType(eventType)
  );
  if (blocked) {
    throw new HorodateurPhase1Error(blocked.message, {
      code: blocked.code,
      status: blocked.status,
    });
  }
}

function resolveEventDates(occurredAt: string) {
  return {
    workDate: getLocalWorkDate(occurredAt),
    weekStartDate: getWeekStartDate(occurredAt),
  };
}

export async function insertHorodateurEvent(input: HorodateurPhase1InsertEventInput) {
  const fallback = resolveEventDates(input.occurredAt);
  const workDate = String(input.workDate ?? "").trim() || fallback.workDate;
  const weekStartDate =
    String(input.weekStartDate ?? "").trim() ||
    getWeekStartDate(`${workDate}T12:00:00Z`);
  return insertEvent({
    ...input,
    workDate,
    weekStartDate,
  });
}

function shouldBypassExceptionWorkflow(event: Pick<
  HorodateurPhase1EventRecord,
  "actor_role" | "source_kind"
>) {
  return event.actor_role === "direction" || event.source_kind === "direction";
}

export async function createPendingExceptionForEvent(options: {
  employeeId: number;
  event: HorodateurPhase1EventRecord;
  requestedByUserId: string | null;
  reasonLabel: string;
  /** Note libre employé / direction — stockée dans horodateur_exceptions.details (distinct du motif système reason_label). */
  employeeNote?: string | null;
  impactMinutes?: number;
}) {
  if (shouldBypassExceptionWorkflow(options.event)) {
    return null;
  }

  if (!options.event.exception_code) {
    throw new HorodateurPhase1Error(
      "Impossible de creer une exception sans exception_code.",
      {
        code: "missing_exception_code",
        status: 500,
      }
    );
  }

  const employee = await getEmployeeById(options.employeeId);
  const occurredAt = getEventOccurredAt(options.event);
  const incidentWorkDate =
    options.event.work_date?.trim() ||
    (occurredAt ? getLocalWorkDate(occurredAt) : null);
  const writeGuard = await blockHorodateurOperationalWrite({
    organizationId: employee?.organizationId,
    incidentWorkDate,
    incidentAtIso: occurredAt,
  });
  if (!writeGuard.allowed) {
    return null;
  }

  const existingShift = await getShiftByEmployeeAndWorkDate(
    options.employeeId,
    options.event.work_date ??
      getLocalWorkDate(getEventOccurredAt(options.event) ?? new Date().toISOString())
  );

  return insertException({
    employeeId: options.employeeId,
    shiftId: existingShift?.id ?? null,
    sourceEventId: options.event.id,
    exceptionType: options.event.exception_code,
    reasonLabel: options.reasonLabel,
    details: options.employeeNote?.trim() ? options.employeeNote.trim() : null,
    impactMinutes: options.impactMinutes ?? 0,
    requestedByUserId: options.requestedByUserId,
  });
}

async function findActivePendingPunchOutForEmployee(employeeId: number) {
  const [pendingEvents, approvedEvents] = await Promise.all([
    listEventsForEmployee({ employeeId, statuses: ["en_attente"] }),
    listEventsForEmployee({ employeeId, statuses: ["normal", "approuve"] }),
  ]);

  return findActivePendingPunchOutFromEvents(pendingEvents, approvedEvents);
}

async function buildPendingPunchOutSnapshot(
  employeeId: number
): Promise<HorodateurPendingPunchOutSnapshot | null> {
  const pendingEvent = await findActivePendingPunchOutForEmployee(employeeId);
  if (!pendingEvent) {
    return null;
  }

  const occurredAt = getEventOccurredAt(pendingEvent);
  if (!occurredAt) {
    return null;
  }

  const pendingExceptions = await listPendingExceptions({ employeeId });
  const linkedException =
    pendingExceptions.find(
      (item) => item.source_event_id === pendingEvent.id && item.status === "en_attente"
    ) ?? null;

  return {
    eventId: pendingEvent.id,
    occurredAt,
    workDate: pendingEvent.work_date ?? getLocalWorkDate(occurredAt),
    exceptionType: linkedException?.exception_type ?? pendingEvent.exception_code ?? null,
    payrollValidationPending: true,
  };
}

async function resolveAlreadySubmittedPunchOutResult(options: {
  employee: HorodateurPhase1EmployeeProfile;
  pendingEvent: HorodateurPhase1EventRecord;
}): Promise<HorodateurPhase1CreatePunchResult> {
  const occurredAt = getEventOccurredAt(options.pendingEvent);
  const workDate =
    options.pendingEvent.work_date ??
    (occurredAt ? getLocalWorkDate(occurredAt) : getLocalWorkDate(new Date().toISOString()));

  const [shift, currentState, pendingExceptions] = await Promise.all([
    recomputeShiftForDate(options.employee.employeeId, workDate),
    recomputeCurrentState(options.employee.employeeId),
    listPendingExceptions({ employeeId: options.employee.employeeId }),
  ]);

  const linkedException =
    pendingExceptions.find(
      (item) =>
        item.source_event_id === options.pendingEvent.id && item.status === "en_attente"
    ) ?? null;

  return {
    event: options.pendingEvent,
    exception: linkedException,
    currentState,
    shift,
    alreadySubmitted: true,
    alreadySubmittedMessage: occurredAt
      ? formatPendingPunchOutSubmittedMessage(occurredAt)
      : "Votre sortie a deja ete soumise et attend la validation de la direction.",
  };
}

function tryCreateAdminClient(): SupabaseClient | null {
  try {
    return createAdminSupabaseClient();
  } catch {
    return null;
  }
}

const operationalCutoverCache = new Map<
  string,
  { cutoverAtIso: string | null; cutoverWorkDate: string | null; maintenanceLocked: boolean }
>();

function emptyOperationalGuard() {
  return { cutoverAtIso: null, cutoverWorkDate: null, maintenanceLocked: false };
}

async function getOperationalCutover(organizationId: string | null | undefined) {
  const org = organizationId?.trim() || "";
  if (!org) {
    return emptyOperationalGuard();
  }
  const cached = operationalCutoverCache.get(org);
  if (cached) {
    return cached;
  }
  const admin = tryCreateAdminClient();
  if (!admin) {
    return emptyOperationalGuard();
  }
  const { data } = await admin
    .from("organization_settings")
    .select("operational_policies")
    .eq("organization_id", org)
    .maybeSingle();
  const policies = data?.operational_policies as
    | {
        horodateur_operational_cutover_at?: unknown;
        horodateur_exception_maintenance_lock?: unknown;
      }
    | null;
  const raw = policies?.horodateur_operational_cutover_at;
  const cutoverAtIso = typeof raw === "string" && raw.trim() ? raw.trim() : null;
  const result = {
    cutoverAtIso,
    cutoverWorkDate: cutoverAtIso ? getLocalWorkDate(cutoverAtIso) : null,
    maintenanceLocked: readHorodateurMaintenanceLock(
      policies?.horodateur_exception_maintenance_lock
    ),
  };
  operationalCutoverCache.set(org, result);
  return result;
}

async function blockHorodateurOperationalWrite(input: {
  organizationId?: string | null;
  incidentWorkDate: string | null;
  incidentAtIso?: string | null;
}) {
  const guard = await getOperationalCutover(input.organizationId);
  return evaluateHorodateurOperationalWrite({
    organizationId: input.organizationId,
    incidentWorkDate: input.incidentWorkDate,
    incidentAtIso: input.incidentAtIso,
    cutoverAtIso: guard.cutoverAtIso,
    cutoverWorkDate: guard.cutoverWorkDate,
    maintenanceLocked: guard.maintenanceLocked,
  });
}

async function notifyDirectionOfPendingException(options: {
  employee: HorodateurPhase1EmployeeProfile;
  exception: HorodateurPhase1ExceptionRecord;
  event: HorodateurPhase1EventRecord;
}) {
  const config = await getHorodateurDirectionAlertConfig();
  const recipients = await resolveDirectionRecipients(config);

  if (
    options.exception.status !== "en_attente" ||
    ((!config.email_enabled || options.exception.direction_email_notified_at) &&
      (!config.sms_enabled || options.exception.direction_sms_notified_at))
  ) {
    return options.exception;
  }

  const exceptionWorkDate =
    options.event.work_date?.trim() ||
    getLocalWorkDate(
      getEventOccurredAt(options.event) ?? options.exception.requested_at
    );
  const notificationGuard = await blockHorodateurOperationalWrite({
    organizationId: options.employee.organizationId,
    incidentWorkDate: exceptionWorkDate,
    incidentAtIso: getEventOccurredAt(options.event) ?? options.exception.requested_at,
  });
  if (!notificationGuard.allowed) {
    return options.exception;
  }
  if (
    shouldGrandfatherHistoricalAlert({
      incidentWorkDate: exceptionWorkDate,
      todayWorkDate: getLocalWorkDate(new Date().toISOString()),
    })
  ) {
    return updateExceptionNotificationStatus({
      exceptionId: options.exception.id,
      directionEmailNotifiedAt:
        options.exception.direction_email_notified_at ?? new Date().toISOString(),
      directionSmsNotifiedAt:
        options.exception.direction_sms_notified_at ?? new Date().toISOString(),
    });
  }

  const admin = tryCreateAdminClient();
  let alertId: string | null = null;

  try {
    if (admin) {
      const companyKey = await getChauffeurCompanyKey(admin, options.employee.employeeId);
      const ins = await dualWriteHorodateurExceptionCreated({
        supabase: admin,
        exceptionId: options.exception.id,
        employeeId: options.employee.employeeId,
        companyKey,
        employeeName: options.employee.fullName,
        reasonLabel: options.exception.reason_label,
        employeeNote: options.exception.details,
        exceptionType: options.exception.exception_type,
        occurredAt: getEventOccurredAt(options.event),
      });
      alertId = ins.id;
      if (!alertId && ins.skippedDuplicate) {
        alertId = await findOpenAppAlertIdByDedupeKey(
          admin,
          `horodateur_exception:${options.exception.id}`
        );
      }
    }

    const urgent = isUrgentHorodateurIncident({
      incidentType: "exception_pending",
      exceptionType: options.exception.exception_type,
    });
    const notificationResult = await notifyDirectionOfHorodateurException({
      exceptionId: options.exception.id,
      employeeName: options.employee.fullName,
      employeeEmail: options.employee.email,
      employeePhone: options.employee.phoneNumber,
      company: options.employee.primaryCompany,
      exceptionType: options.exception.exception_type,
      reasonLabel: options.exception.reason_label,
      employeeNote: options.exception.details,
      occurredAt: getEventOccurredAt(options.event),
      requestedAt: options.exception.requested_at,
      managementUrl: "/direction/horodateur",
      emailEnabled: shouldSendHorodateurChannel({
        channel: "email",
        urgent,
        alreadySent: Boolean(options.exception.direction_email_notified_at),
        recipientCountToday: 0,
      }),
      smsEnabled: shouldSendHorodateurChannel({
        channel: "sms",
        urgent,
        alreadySent: Boolean(options.exception.direction_sms_notified_at),
        recipientCountToday: 0,
      }),
      recipientEmails: recipients.directionEmails,
      recipientSmsNumbers: recipients.directionSmsNumbers,
    });

    if (admin) {
      if (alertId) {
        await recordDeliveriesFromHorodateurDirectionNotify(admin, alertId, {
          email: {
            ok: notificationResult.email.ok,
            skipped: Boolean(notificationResult.email.skipped),
            reason: notificationResult.email.reason ?? null,
            recipients: notificationResult.email.recipients ?? [],
          },
          sms: {
            sent: notificationResult.sms.sent,
            skipped: Boolean(notificationResult.sms.skipped),
            reason: notificationResult.sms.reason ?? null,
            recipients: notificationResult.sms.recipients ?? [],
          },
        });
      }
      if (!notificationResult.email.ok && !notificationResult.email.skipped) {
        await logNotificationFailureAppAlert({
          supabase: admin,
          sourceModule: "horodateur",
          sourceId: options.exception.id,
          channel: "email",
          errorMessage: notificationResult.email.reason ?? "direction_email_failed",
          recipient: notificationResult.email.recipients?.[0] ?? null,
        });
      }
      if (!notificationResult.sms.sent && !notificationResult.sms.skipped) {
        await logNotificationFailureAppAlert({
          supabase: admin,
          sourceModule: "horodateur",
          sourceId: options.exception.id,
          channel: "sms",
          errorMessage: notificationResult.sms.reason ?? "direction_sms_failed",
          recipient: notificationResult.sms.recipients?.[0] ?? null,
        });
      }
    }

    const nowIso = new Date().toISOString();
    const shouldPersistEmail =
      notificationResult.email.ok && !options.exception.direction_email_notified_at;
    const shouldPersistSms =
      notificationResult.sms.sent && !options.exception.direction_sms_notified_at;

    if (!shouldPersistEmail && !shouldPersistSms) {
      return options.exception;
    }

    return updateExceptionNotificationStatus({
      exceptionId: options.exception.id,
      directionEmailNotifiedAt: shouldPersistEmail ? nowIso : undefined,
      directionSmsNotifiedAt: shouldPersistSms ? nowIso : undefined,
    });
  } catch (error) {
    console.error("[horodateur-service] pending exception notification failed", {
      exceptionId: options.exception.id,
      employeeId: options.employee.employeeId,
      errorMessage: error instanceof Error ? error.message : String(error),
    });

    return options.exception;
  }
}

function getReminderReferenceTime(exception: HorodateurPhase1ExceptionRecord) {
  const values = [
    exception.direction_email_notified_at,
    exception.direction_sms_notified_at,
    exception.requested_at,
  ]
    .filter((value): value is string => Boolean(value))
    .map((value) => new Date(value).getTime())
    .filter((value) => Number.isFinite(value));

  return values.length > 0 ? Math.max(...values) : Date.now();
}

export async function processPendingExceptionReminders() {
  const config = await getHorodateurDirectionAlertConfig();
  const recipients = await resolveDirectionRecipients(config);
  const organizationIds = await listPendingExceptionOrganizationIds();
  const pendingExceptions = (
    await Promise.all(
      organizationIds.map((organizationId) =>
        listPendingExceptionsForDirection({ organizationId })
      )
    )
  ).flat();
  const now = Date.now();
  const admin = tryCreateAdminClient();
  const processed: Array<{
    exceptionId: string;
    emailSent: boolean;
    smsSent: boolean;
  }> = [];

  const todayWorkDate = getLocalWorkDate(new Date().toISOString());
  let reminderEmailSentToday = 0;

  for (const item of pendingExceptions) {
    const incidentWorkDate =
      item.event?.work_date?.trim() ||
      (item.event?.occurredAt
        ? getLocalWorkDate(item.event.occurredAt)
        : getLocalWorkDate(item.requested_at));
    const reminderGuard = await blockHorodateurOperationalWrite({
      organizationId: item.organization_id ?? item.employee?.organizationId,
      incidentWorkDate,
      incidentAtIso: item.event?.occurredAt ?? item.requested_at,
    });
    if (!reminderGuard.allowed) {
      continue;
    }
    if (
      shouldGrandfatherHistoricalAlert({
        incidentWorkDate,
        todayWorkDate,
      })
    ) {
      if (
        !item.direction_reminder_email_notified_at ||
        !item.direction_reminder_sms_notified_at
      ) {
        await updateExceptionNotificationStatus({
          exceptionId: item.id,
          directionReminderEmailNotifiedAt:
            item.direction_reminder_email_notified_at ?? new Date().toISOString(),
          directionReminderSmsNotifiedAt:
            item.direction_reminder_sms_notified_at ?? new Date().toISOString(),
        });
      }
      continue;
    }

    const emailAlreadyReminded = Boolean(
      item.direction_reminder_email_notified_at ||
        item.direction_email_notified_at
    );
    const smsAlreadyReminded = true;

    if (!config.email_enabled || emailAlreadyReminded) {
      if (
        !item.direction_reminder_email_notified_at ||
        !item.direction_reminder_sms_notified_at
      ) {
        await updateExceptionNotificationStatus({
          exceptionId: item.id,
          directionReminderEmailNotifiedAt:
            item.direction_reminder_email_notified_at ?? new Date().toISOString(),
          directionReminderSmsNotifiedAt:
            item.direction_reminder_sms_notified_at ?? new Date().toISOString(),
        });
      }
      continue;
    }

    if (item.status !== "en_attente") {
      continue;
    }

    const reminderAt =
      getReminderReferenceTime(item) + config.reminder_delay_minutes * 60 * 1000;

    if (now < reminderAt) {
      continue;
    }

    if (!item.employee || !item.event) {
      continue;
    }

    let alertId: string | null = null;
    if (admin) {
      const companyKey = await getChauffeurCompanyKey(admin, item.employee.employeeId);
      const ins = await dualWriteHorodateurExceptionCreated({
        supabase: admin,
        exceptionId: item.id,
        employeeId: item.employee.employeeId,
        companyKey,
        employeeName: item.employee.fullName,
        reasonLabel: item.reason_label,
        employeeNote: item.details,
        exceptionType: item.exception_type,
        occurredAt: item.event.occurredAt,
      });
      alertId = ins.id;
      if (!alertId && ins.skippedDuplicate) {
        alertId = await findOpenAppAlertIdByDedupeKey(
          admin,
          `horodateur_exception:${item.id}`
        );
      }
    }

    const sendReminderEmail = shouldSendHorodateurChannel({
      channel: "email",
      urgent: false,
      alreadySent: emailAlreadyReminded,
      recipientCountToday: reminderEmailSentToday,
    });

    const notificationResult = await notifyDirectionOfHorodateurException({
      exceptionId: item.id,
      employeeName: item.employee.fullName,
      employeeEmail: item.employee.email,
      employeePhone: item.employee.phoneNumber,
      company: item.employee.primaryCompany,
      exceptionType: item.exception_type,
      reasonLabel: item.reason_label,
      employeeNote: item.details,
      occurredAt: item.event.occurredAt,
      requestedAt: item.requested_at,
      managementUrl: "/direction/horodateur",
      emailEnabled: config.email_enabled && sendReminderEmail,
      smsEnabled: config.sms_enabled && !smsAlreadyReminded,
      recipientEmails: recipients.directionEmails,
      recipientSmsNumbers: recipients.directionSmsNumbers,
      isReminder: true,
    });

    if (admin) {
      if (alertId) {
        await recordDeliveriesFromHorodateurDirectionNotify(admin, alertId, {
          email: {
            ok: notificationResult.email.ok,
            skipped: Boolean(notificationResult.email.skipped),
            reason: notificationResult.email.reason ?? null,
            recipients: notificationResult.email.recipients ?? [],
          },
          sms: {
            sent: notificationResult.sms.sent,
            skipped: Boolean(notificationResult.sms.skipped),
            reason: notificationResult.sms.reason ?? null,
            recipients: notificationResult.sms.recipients ?? [],
          },
        });
      }
      if (!notificationResult.email.ok && !notificationResult.email.skipped) {
        await logNotificationFailureAppAlert({
          supabase: admin,
          sourceModule: "horodateur",
          sourceId: item.id,
          channel: "email",
          errorMessage: notificationResult.email.reason ?? "direction_email_failed",
          recipient: notificationResult.email.recipients?.[0] ?? null,
        });
      }
      if (!notificationResult.sms.sent && !notificationResult.sms.skipped) {
        await logNotificationFailureAppAlert({
          supabase: admin,
          sourceModule: "horodateur",
          sourceId: item.id,
          channel: "sms",
          errorMessage: notificationResult.sms.reason ?? "direction_sms_failed",
          recipient: notificationResult.sms.recipients?.[0] ?? null,
        });
      }
    }

    const nowIso = new Date().toISOString();
    const shouldPersistEmail =
      notificationResult.email.ok &&
      config.email_enabled &&
      !emailAlreadyReminded;
    const shouldPersistSms =
      notificationResult.sms.sent &&
      config.sms_enabled &&
      !smsAlreadyReminded;

    if (shouldPersistEmail || shouldPersistSms) {
      await updateExceptionNotificationStatus({
        exceptionId: item.id,
        directionReminderEmailNotifiedAt: shouldPersistEmail ? nowIso : undefined,
        directionReminderSmsNotifiedAt: shouldPersistSms ? nowIso : undefined,
      });
    }
    if (shouldPersistEmail) {
      reminderEmailSentToday += 1;
    }

    processed.push({
      exceptionId: item.id,
      emailSent: shouldPersistEmail,
      smsSent: shouldPersistSms,
    });
  }

  return {
    processedCount: processed.length,
    processed,
    reminderDelayMinutes: config.reminder_delay_minutes,
  };
}

function sortHorodateurEventsByOccurredAt(events: HorodateurPhase1EventRecord[]) {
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
    return String(left.id).localeCompare(String(right.id));
  });
}

function hasApprovedRetroactiveShiftStartInEvents(events: HorodateurPhase1EventRecord[]) {
  const approvedEvents = events.filter((event) =>
    isApprovedHorodateurEventStatus(event.status)
  );
  const orderedApproved = sortHorodateurEventsByOccurredAt(approvedEvents);
  return orderedApproved.some((event) =>
    shouldTreatApprovedEventAsShiftStart(event, orderedApproved)
  );
}

function hasEmployeeMorningPresenceForDay(options: {
  events: HorodateurPhase1EventRecord[];
  currentState: HorodateurPhase1CurrentStateRecord | null;
}) {
  return (
    hasRealMorningPunchInForWorkDay(options.events, options.currentState) ||
    hasApprovedRetroactiveShiftStartInEvents(options.events)
  );
}

/** Quart déjà ouvert : entrée matin réelle ou état opérationnel actif (jamais AUTO_MISSING système). */
function hasOpenOrStartedShiftForExpectedPunchSms(options: {
  currentState: HorodateurPhase1CurrentStateRecord | null;
  events: HorodateurPhase1EventRecord[];
}) {
  return hasEmployeeMorningPresenceForDay(options);
}

function hasStartedShiftToday(
  events: HorodateurPhase1EventRecord[],
  currentState: HorodateurPhase1CurrentStateRecord | null
) {
  if (hasEmployeeMorningPresenceForDay({ events, currentState })) {
    return true;
  }

  return currentState?.current_state === "termine";
}

function formatLocalTimeLabel(isoOrDate: string | Date) {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  return date.toLocaleTimeString("fr-CA", {
    timeZone: TORONTO_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function hasPendingShiftStartException(
  pendingExceptions: HorodateurPhase1ExceptionRecord[],
  eventsToday: HorodateurPhase1EventRecord[]
) {
  const eventsById = new Map(eventsToday.map((event) => [event.id, event]));
  return pendingExceptions.some((item) => {
    if (item.status !== "en_attente") return false;
    if (
      item.exception_type !== "missing_punch_adjustment" &&
      item.exception_type !== "outside_schedule"
    ) {
      return false;
    }
    const source = eventsById.get(item.source_event_id);
    if (!source || isAutomaticMissingPendingPunchIn(source)) return false;
    return true;
  });
}

export function buildEmployeeLatenessContext(options: {
  employee: HorodateurPhase1EmployeeProfile;
  currentState: HorodateurPhase1CurrentStateRecord;
  pendingExceptions: HorodateurPhase1ExceptionRecord[];
  eventsToday: HorodateurPhase1EventRecord[];
  effectiveSchedule?: HorodateurEffectiveScheduleForDate;
  now?: Date;
}): HorodateurPhase1LatenessContext {
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const { workDate } = getTodayWorkDateAndDay(now);
  const effectiveSchedule = options.effectiveSchedule ?? { kind: "habitual" as const };
  const empty: HorodateurPhase1LatenessContext = {
    workDate,
    isLate: false,
    lateMinutes: 0,
    scheduledStartAt: null,
    scheduledStartLabel: null,
    currentAt: nowIso,
    currentLabel: formatLocalTimeLabel(now),
    isWithinScheduleWindow: true,
    canPunchNow: false,
    canRequestRetroactiveCorrection: false,
    showLateStartCard: false,
  };

  const resolvedStateEarly = resolveInitialCurrentState(options.currentState);
  const shiftStartedEarly = hasStartedShiftToday(
    options.eventsToday,
    options.currentState
  );
  const pendingStartEarly = hasPendingShiftStartException(
    options.pendingExceptions,
    options.eventsToday
  );
  const canStartWithoutSchedule =
    (resolvedStateEarly === "hors_quart" &&
      !shiftStartedEarly &&
      !pendingStartEarly) ||
    (resolvedStateEarly === "termine" && !pendingStartEarly);

  const dayAuthorization = evaluatePunchInDayAuthorization({
    employee: options.employee,
    occurredAtIso: nowIso,
    effectiveSchedule,
  });
  if (!dayAuthorization.authorized) {
    return {
      ...empty,
      canPunchNow: false,
      canRequestRetroactiveCorrection: false,
    };
  }

  const scheduleEmployee = dayAuthorization.employeeForWindow;

  if (!scheduleEmployee.scheduleStart?.trim()) {
    return {
      ...empty,
      canPunchNow: canStartWithoutSchedule,
      canRequestRetroactiveCorrection: canStartWithoutSchedule,
    };
  }

  const scheduledStartAt = buildTorontoTimestamp(
    workDate,
    scheduleEmployee.scheduleStart,
    now
  );
  const scheduledStartLabel =
    scheduleEmployee.scheduleStart?.trim().slice(0, 5) ??
    formatLocalTimeLabel(scheduledStartAt);
  const isWithinScheduleWindow = isWithinScheduledWindowForEmployee(
    scheduleEmployee,
    nowIso
  );
  const isLate = isEmployeeLateForScheduledShiftStart(
    scheduleEmployee,
    nowIso,
    HORODATEUR_DEFAULT_LATENESS_TOLERANCE_MINUTES
  );
  const scheduledStartMinutes = getScheduledStartMinutes(scheduleEmployee.scheduleStart);
  const lateMinutes =
    isLate && scheduledStartMinutes != null
      ? Math.max(
          0,
            getMinutesSinceLocalMidnight(nowIso) -
            scheduledStartMinutes -
            Math.max(
              0,
              scheduleEmployee.toleranceBeforeStartMinutes ??
                HORODATEUR_DEFAULT_LATENESS_TOLERANCE_MINUTES
            )
        )
      : 0;

  const shiftAlreadyStarted = hasStartedShiftToday(
    options.eventsToday,
    options.currentState
  );
  const resolvedState = resolveInitialCurrentState(options.currentState);
  const horsQuart = resolvedState === "hors_quart";
  const shiftCompletedToday = resolvedState === "termine";
  const pendingStartException = hasPendingShiftStartException(
    options.pendingExceptions,
    options.eventsToday
  );

  const canStartAfterCompletedShift =
    shiftCompletedToday && !pendingStartException;
  const canStartFreshShift =
    horsQuart && !shiftAlreadyStarted && !pendingStartException;
  const canStartShiftActions = canStartAfterCompletedShift || canStartFreshShift;

  return {
    workDate,
    isLate,
    lateMinutes,
    scheduledStartAt,
    scheduledStartLabel,
    currentAt: nowIso,
    currentLabel: formatLocalTimeLabel(now),
    isWithinScheduleWindow,
    canPunchNow: canStartShiftActions,
    canRequestRetroactiveCorrection: canStartShiftActions,
    showLateStartCard: isLate && canStartFreshShift,
  };
}

function shouldForceLateStartShiftException(): boolean {
  return false;
}

function buildLateStartExceptionClassification(options: {
  employee: HorodateurPhase1EmployeeProfile;
  occurredAt: string;
  note?: string | null;
}): HorodateurPhase1Classification {
  const scheduledLabel = options.employee.scheduleStart ?? "—";
  const employeeNote = options.note?.trim() ?? null;

  return {
    status: "en_attente",
    requiresApproval: true,
    exceptionType: "missing_punch_adjustment",
    reasonLabel: "Retard debut de quart — correction en attente",
    details:
      employeeNote ??
      `Pointage apres l heure prevue (${scheduledLabel}). Validation direction requise.`,
  };
}

async function shouldSkipLatenessNotification(options: {
  employee: HorodateurPhase1EmployeeProfile;
  workDate: string;
  events: HorodateurPhase1EventRecord[];
}) {
  const approvedOrReviewedExceptions = await listExceptionsForEmployeeWorkDate({
    employeeId: options.employee.employeeId,
    workDate: options.workDate,
    statuses: ["approuve", "modifie"],
  });

  return approvedOrReviewedExceptions.length > 0;
}

export async function processLateEmployeeNotifications() {
  const now = new Date();
  const { workDate, weekday } = getTodayWorkDateAndDay(now);
  const currentMinutes = getTorontoCurrentMinutes(now);
  const config = await getHorodateurDirectionAlertConfig();
  const recipients = await resolveDirectionRecipients(config);
  const employees = await listActiveEmployees();
  const escalation = resolveMissingPunchEscalationMinutes(
    config.reminder_delay_minutes
  );
  const processed: Array<{
    employeeId: number;
    workDate: string;
    directionEmailSent: boolean;
    directionSmsSent: boolean;
    employeeSmsSent: boolean;
  }> = [];
  const digestEmployees: Array<{
    employeeId: number;
    employeeName: string | null;
    scheduledStartAt: string;
  }> = [];
  let detectedCount = 0;
  let directionSmsSentToday = 0;

  for (const employee of employees) {
    if (!employee.active) {
      continue;
    }

    const scheduleContext = await resolveHorodateurAlertScheduleContext(employee, workDate);
    if (!scheduleContext.scheduled || !scheduleContext.shiftStart) {
      continue;
    }

    const scheduledStartAt = buildTorontoTimestamp(workDate, scheduleContext.shiftStart, now);
    const latenessGuard = await blockHorodateurOperationalWrite({
      organizationId: employee.organizationId,
      incidentWorkDate: workDate,
      incidentAtIso: scheduledStartAt,
    });
    if (!latenessGuard.allowed) {
      continue;
    }

    const scheduledStartMinutes = getScheduledStartMinutes(scheduleContext.shiftStart);

    if (scheduledStartMinutes == null) {
      continue;
    }

    const directionAlertMinutes = HORODATEUR_DIRECTION_ABSENCE_ALERT_MINUTES;
    const lateThresholdMinutes = scheduledStartMinutes + directionAlertMinutes;

    if (currentMinutes <= lateThresholdMinutes) {
      continue;
    }

    const [events, currentState, existingNotification] = await Promise.all([
      listEventsForEmployee({
        employeeId: employee.employeeId,
        workDate,
      }),
      getCurrentStateByEmployeeId(employee.employeeId),
      getLatenessNotification(employee.employeeId, workDate),
    ]);

    if (hasStartedShiftToday(events, currentState)) {
      continue;
    }

    if (
      await shouldSkipLatenessNotification({
        employee,
        workDate,
        events,
      })
    ) {
      if (!existingNotification?.resolution_reason) {
        await upsertLatenessNotification({
          employeeId: employee.employeeId,
          workDate,
          scheduledStartAt: buildTorontoTimestamp(workDate, scheduleContext.shiftStart, now),
          resolutionReason: "approved_exception_or_absence",
        });
      }
      continue;
    }

    const lateDetectedAt = now.toISOString();
    const notification =
      existingNotification ??
      (await upsertLatenessNotification({
        employeeId: employee.employeeId,
        workDate,
        scheduledStartAt,
        lateDetectedAt,
      }));

    if (notification.late_direction_sms_notified_at) {
      directionSmsSentToday += 1;
    }

    detectedCount += 1;

    const expectedScheduleItems = resolveExpectedPunchScheduleItems({
      employee,
      weekdayFr: weekday,
    });
    const expectedPunchCoversShiftStart = expectedScheduleItems.some(
      (item) => item.eventType === "quart_debut"
    );

    const minutesLate = Math.max(0, currentMinutes - scheduledStartMinutes);
    const urgent = isUrgentHorodateurIncident({
      incidentType: "absence_or_late",
      minutesLate,
      urgentAfterMinutes: escalation.priorityMinutes,
    });
    const shouldQueueDirectionEmail =
      config.email_enabled && !notification.late_direction_email_notified_at;
    const shouldSendDirectionSms = shouldSendHorodateurChannel({
      channel: "sms",
      urgent,
      alreadySent: Boolean(notification.late_direction_sms_notified_at),
      recipientCountToday: directionSmsSentToday,
    }) && config.sms_enabled;
    const shouldSendEmployeeSms =
      employee.alertSmsEnabled !== false &&
      employee.smsAlertQuartDebut !== false &&
      !notification.late_employee_sms_notified_at &&
      !expectedPunchCoversShiftStart;

    if (shouldQueueDirectionEmail) {
      digestEmployees.push({
        employeeId: employee.employeeId,
        employeeName: employee.fullName,
        scheduledStartAt,
      });
    }

    if (!shouldSendDirectionSms && !shouldSendEmployeeSms && !shouldQueueDirectionEmail) {
      continue;
    }

    const result = await notifyHorodateurLateness({
      employeeName: employee.fullName,
      employeePhone: employee.phoneNumber,
      scheduledStartAt,
      detectedAt: lateDetectedAt,
      managementUrl: "/direction/horodateur",
      emailEnabled: false,
      smsEnabled: shouldSendDirectionSms,
      employeeSmsEnabled: shouldSendEmployeeSms,
      recipientEmails: recipients.directionEmails,
      recipientSmsNumbers: recipients.directionSmsNumbers,
    });

    const nowIso = new Date().toISOString();
    const directionSmsSent = shouldSendDirectionSms && result.directionSms.sent;
    const employeeSmsSent = shouldSendEmployeeSms && result.employeeSms.sent;
    if (directionSmsSent) {
      directionSmsSentToday += 1;
    }

    if (directionSmsSent || employeeSmsSent) {
      await upsertLatenessNotification({
        employeeId: employee.employeeId,
        workDate,
        scheduledStartAt,
        lateDirectionSmsNotifiedAt: directionSmsSent ? nowIso : undefined,
        lateEmployeeSmsNotifiedAt: employeeSmsSent ? nowIso : undefined,
      });
    }

    processed.push({
      employeeId: employee.employeeId,
      workDate,
      directionEmailSent: false,
      directionSmsSent,
      employeeSmsSent,
    });
  }

  if (digestEmployees.length > 0 && config.email_enabled) {
    const digest = await notifyHorodateurLatenessDigest({
      workDate,
      employees: digestEmployees,
      managementUrl: "/direction/horodateur",
      emailEnabled: true,
      recipientEmails: recipients.directionEmails,
    });
    if (digest.ok && !digest.skipped) {
      const nowIso = new Date().toISOString();
      for (const item of digestEmployees) {
        await upsertLatenessNotification({
          employeeId: item.employeeId,
          workDate,
          scheduledStartAt: item.scheduledStartAt,
          lateDirectionEmailNotifiedAt: nowIso,
        });
        const existing = processed.find(
          (row) => row.employeeId === item.employeeId
        );
        if (existing) {
          existing.directionEmailSent = true;
        } else {
          processed.push({
            employeeId: item.employeeId,
            workDate,
            directionEmailSent: true,
            directionSmsSent: false,
            employeeSmsSent: false,
          });
        }
      }
    }
  }

  return {
    processedCount: processed.length,
    detectedCount,
    workDate,
    processed,
  };
}

async function countEmployeeReminderSms(employeeId: number, workDate: string): Promise<number> {
  try {
    const supabase = createAdminSupabaseClient();
    const { count, error } = await supabase
      .from("sms_alerts_log")
      .select("id", { count: "exact", head: true })
      .eq("chauffeur_id", employeeId)
      .eq("status", "sent")
      .eq("metadata->>work_date", workDate)
      .not("alert_type", "like", "horodateur_direction%");
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

export async function processExpectedPunchSmsNotifications(options?: {
  toleranceMinutes?: number;
}) {
  const alertConfig = await getHorodateurDirectionAlertConfig();
  const escalation = resolveMissingPunchEscalationMinutes(
    options?.toleranceMinutes ?? alertConfig.reminder_delay_minutes
  );
  // Seuil « rappel doux » = délai de rappel configuré
  const now = new Date();
  const { workDate, weekday } = getTodayWorkDateAndDay(now);
  const currentMinutes = getTorontoCurrentMinutes(now);
  const toleranceMinutes = Math.max(0, escalation.reminderMinutes);
  const employees = await listActiveEmployees();

  const processed: Array<{
    employeeId: number;
    eventType: ExpectedPunchEventType;
    status:
      | "employee_sms_disabled"
      | "event_preference_disabled"
      | "phone_missing"
      | "already_punched"
      | "already_notified"
      | "no_morning_punch_in"
      | "sms_sent"
      | "sms_failed"
      | "too_late_no_catchup"
      | "rule_disabled";
  }> = [];
  const centerByOrganization = new Map<string, Awaited<ReturnType<typeof loadNotificationCenter>>>();
  const peopleByOrganization = new Map<string, Awaited<ReturnType<typeof listNotificationEmployees>>>();

  for (const employee of employees) {
    if (!employee.active) continue;

    const scheduleContext = await resolveHorodateurAlertScheduleContext(employee, workDate);
    if (!scheduleContext.scheduled) {
      continue;
    }

    const expectedItems = resolveExpectedPunchScheduleItems({
      employee,
      weekdayFr: weekday,
    });
    if (expectedItems.length === 0) continue;

    const [existingEvents, currentState] = await Promise.all([
      listEventsForEmployee({
        employeeId: employee.employeeId,
        workDate,
        statuses: ["normal", "approuve", "en_attente"],
      }),
      getCurrentStateByEmployeeId(employee.employeeId),
    ]);

    for (const expected of expectedItems) {
      const expectedSmsGuard = await blockHorodateurOperationalWrite({
        organizationId: employee.organizationId,
        incidentWorkDate: workDate,
        incidentAtIso: buildTorontoTimestamp(workDate, expected.scheduledLabel, now),
      });
      if (!expectedSmsGuard.allowed) {
        continue;
      }

      const delayMinutes = resolveExpectedPunchDelayMinutes(expected.eventType, escalation);
      const elapsedMinutes = minutesAfterScheduled(currentMinutes, expected.scheduledMinutes);

      if (elapsedMinutes < delayMinutes) {
        continue;
      }

      if (elapsedMinutes > delayMinutes + HORORA_SMS_CATCHUP_MAX_MINUTES) {
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          status: "too_late_no_catchup",
        });
        continue;
      }

      const logBase = {
        employeeId: employee.employeeId,
        workDate,
        eventType: expected.eventType,
        scheduledAt: expected.scheduledLabel,
        currentMinutes,
        toleranceMinutes: delayMinutes,
      };

      if (
        expectedPunchRequiresMorningPunchIn(expected.eventType) &&
        !hasEmployeeMorningPresenceForDay({ events: existingEvents, currentState })
      ) {
        console.info("[horodateur-expected-punch-sms] skip", {
          ...logBase,
          reason: "no_morning_punch_in",
        });
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          status: "no_morning_punch_in",
        });
        continue;
      }

      if (employee.alertSmsEnabled === false) {
        console.info("[horodateur-expected-punch-sms] skip", {
          ...logBase,
          reason: "employee_sms_disabled",
        });
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          status: "employee_sms_disabled",
        });
        continue;
      }

      let center = employee.organizationId
        ? centerByOrganization.get(employee.organizationId)
        : undefined;
      if (employee.organizationId) {
        if (!center) {
          center = await loadNotificationCenter(employee.organizationId);
          centerByOrganization.set(employee.organizationId, center);
        }
        if (center.persisted) {
          let people = peopleByOrganization.get(employee.organizationId);
          if (!people) {
            people = await listNotificationEmployees(employee.organizationId);
            peopleByOrganization.set(employee.organizationId, people);
          }
          const person = people.find((item) => item.employeeId === employee.employeeId);
          const category = categoryForPunchEvent(expected.eventType, "missing");
          if (category && person) {
            const effective = resolveEffectiveAlert({
              config: center.config,
              employee: { ...person, organizationId: employee.organizationId },
              category,
            });
            if (!effective.employeeSms) {
              processed.push({
                employeeId: employee.employeeId,
                eventType: expected.eventType,
                status: "rule_disabled",
              });
              continue;
            }
          }
        }
      }

      const policy = center?.persisted
        ? center.config
        : defaultNotificationCenterConfig(employee.organizationId ?? "local");
      if (isQuietHour(currentMinutes, policy.quietHours)) {
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          status: "rule_disabled",
        });
        continue;
      }
      if (
        employee.organizationId &&
        isInteractivePunchEvent(expected.eventType) &&
        (await hasSmsReminderStop({
          organizationId: employee.organizationId,
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          workDate,
        }))
      ) {
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          status: "already_notified",
        });
        continue;
      }
      const remindersToday = await countEmployeeReminderSms(employee.employeeId, workDate);
      if (remindersToday >= policy.employeeDailySmsLimit) {
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          status: "rule_disabled",
        });
        continue;
      }

      if (!employeeWantsPunchSmsForEvent(employee, expected.eventType)) {
        console.info("[horodateur-expected-punch-sms] skip", {
          ...logBase,
          reason: "event_preference_disabled",
        });
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          status: "event_preference_disabled",
        });
        continue;
      }

      const phoneE164 = normalizePhoneToTwilioE164(employee.phoneNumber);
      if (!phoneE164) {
        console.warn("[horodateur-expected-punch-sms] skip", {
          ...logBase,
          reason: "phone_missing",
        });
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          status: "phone_missing",
        });
        continue;
      }

      if (expected.eventType === "quart_debut") {
        if (
          hasOpenOrStartedShiftForExpectedPunchSms({
            currentState,
            events: existingEvents,
          })
        ) {
          console.info("[horodateur-expected-punch-sms] skip", {
            ...logBase,
            reason: "shift_already_started",
          });
          processed.push({
            employeeId: employee.employeeId,
            eventType: expected.eventType,
            status: "already_punched",
          });
          continue;
        }
      } else if (
        existingEvents.some((item) => countsAsRealExpectedPunch(item, expected.eventType))
      ) {
        console.info("[horodateur-expected-punch-sms] skip", {
          ...logBase,
          reason: "already_punched",
        });
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          status: "already_punched",
        });
        continue;
      }

      const alreadyNotified = await hasExpectedPunchSmsNotificationLog({
        employeeId: employee.employeeId,
        workDate,
        eventType: expected.eventType,
      });
      if (alreadyNotified) {
        console.info("[horodateur-expected-punch-sms] skip", {
          ...logBase,
          reason: "already_notified",
        });
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          status: "already_notified",
        });
        continue;
      }

      const secureLink =
        employee.organizationId && isInteractivePunchEvent(expected.eventType)
        ? await createSmsActionLink({
            organizationId: employee.organizationId,
            employeeId: employee.employeeId,
            audience: "employee",
            recipientRef: String(employee.employeeId),
            eventType: expected.eventType,
            workDate,
            scheduledLabel: expected.scheduledLabel,
            ttlMinutes: 12 * 60,
          })
        : null;

      const sms = await notifyEmployeeExpectedPunchSms({
        employeeId: employee.employeeId,
        phoneRaw: employee.phoneNumber,
        eventType: expected.eventType,
        scheduledTimeLabel: expected.scheduledLabel,
        preferenceEnabled: true,
        secureLink,
      });

      const logAttemptAt = new Date().toISOString();
      await insertHorodateurSmsAlertLog({
        userId: employee.authUserId,
        chauffeurId: employee.employeeId,
        companyContext: employee.primaryCompany,
        alertType: `horodateur_expected_punch:${expected.eventType}`,
        message: expected.scheduledLabel,
        status: sms.sent ? "sent" : "failed",
        relatedTable: "horodateur_events",
        relatedId: null,
        metadata: {
          sms_target_type: "employee_expected_punch",
          work_date: workDate,
          event_type: expected.eventType,
          scheduled_at: expected.scheduledLabel,
          tolerance_minutes: toleranceMinutes,
          phone_present: true,
          sms_skipped: sms.skipped,
          sms_reason: sms.reason ?? null,
          delivery_status: sms.sent ? "accepted" : sms.skipped ? "skipped" : "failed",
          provider_sid: sms.providerSid ?? null,
        },
        sentAt: sms.sent ? logAttemptAt : null,
      });

      if (sms.sent) {
        console.info("[horodateur-expected-punch-sms] result", {
          ...logBase,
          reason: "sms_sent",
        });
      } else {
        console.error("[horodateur-expected-punch-sms] result", {
          ...logBase,
          reason: "sms_failed",
          sms_skipped: sms.skipped,
          sms_reason: sms.reason,
        });
      }

      processed.push({
        employeeId: employee.employeeId,
        eventType: expected.eventType,
        status: sms.sent ? "sms_sent" : "sms_failed",
      });
    }
  }

  return {
    processedCount: processed.length,
    workDate,
    toleranceMinutes,
    processed,
  };
}

function isExpectedPunchStillMissing(options: {
  expectedEventType: ExpectedPunchEventType;
  events: HorodateurPhase1EventRecord[];
  currentState: HorodateurPhase1CurrentStateRecord | null;
}) {
  if (
    expectedPunchRequiresMorningPunchIn(options.expectedEventType) &&
    !hasEmployeeMorningPresenceForDay({
      events: options.events,
      currentState: options.currentState,
    })
  ) {
    return false;
  }

  if (options.expectedEventType === "quart_debut") {
    return !hasOpenOrStartedShiftForExpectedPunchSms({
      currentState: options.currentState,
      events: options.events,
    });
  }

  return !options.events.some((item) =>
    countsAsRealExpectedPunch(item, options.expectedEventType)
  );
}

function findAutoMissingExpectedPunchException(options: {
  exceptions: HorodateurPhase1ExceptionRecord[];
  eventType: ExpectedPunchEventType;
  workDate: string;
}) {
  return (
    options.exceptions.find((item) => {
      if (item.status !== "en_attente") {
        return false;
      }

      const parsed = parseAutoMissingExpectedPunchMarker(item.details);
      if (parsed) {
        return parsed.eventType === options.eventType && parsed.workDate === options.workDate;
      }

      return (
        isAutoMissingExpectedPunchException({
          reasonLabel: item.reason_label,
          details: item.details,
        }) && item.details?.includes(options.eventType) === true
      );
    }) ?? null
  );
}

/**
 * Escalade automatique des punchs attendus manquants (cron lateness-check).
 * Seuils dérivés du « Délai de rappel (minutes) » configuré côté direction.
 */
export async function processMissingExpectedPunchEscalation() {
  const alertConfig = await getHorodateurDirectionAlertConfig();
  const escalation = resolveMissingPunchEscalationMinutes(
    alertConfig.reminder_delay_minutes
  );
  const watchMinutes = escalation.reminderMinutes;
  const exceptionMinutes = escalation.exceptionMinutes;
  const priorityMinutes = escalation.priorityMinutes;

  const now = new Date();
  const { workDate, weekday } = getTodayWorkDateAndDay(now);
  const currentMinutes = getTorontoCurrentMinutes(now);
  const employees = await listActiveEmployees();

  const processed: Array<{
    employeeId: number;
    eventType: ExpectedPunchEventType;
    phase: "watch" | "exception_created" | "priority_escalated" | "skipped";
    reason?: string;
  }> = [];

  for (const employee of employees) {
    if (!employee.active) {
      continue;
    }

    const scheduleContext = await resolveHorodateurAlertScheduleContext(employee, workDate);
    if (!scheduleContext.scheduled) {
      continue;
    }

    const expectedItems = resolveExpectedPunchScheduleItems({
      employee,
      weekdayFr: weekday,
    });
    if (expectedItems.length === 0) {
      continue;
    }

    const [existingEvents, currentState, pendingExceptionsToday] = await Promise.all([
      listEventsForEmployee({
        employeeId: employee.employeeId,
        workDate,
        statuses: ["normal", "approuve", "en_attente"],
      }),
      getCurrentStateByEmployeeId(employee.employeeId),
      listExceptionsForEmployeeWorkDate({
        employeeId: employee.employeeId,
        workDate,
        statuses: ["en_attente"],
      }),
    ]);

    const latenessNotification = await getLatenessNotification(employee.employeeId, workDate);

    for (const expected of expectedItems) {
      const expectedAt = buildTorontoTimestamp(workDate, expected.scheduledLabel, now);
      const missingPunchGuard = await blockHorodateurOperationalWrite({
        organizationId: employee.organizationId,
        incidentWorkDate: workDate,
        incidentAtIso: expectedAt,
      });
      if (!missingPunchGuard.allowed) {
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          phase: "skipped",
          reason: "before_operational_cutover",
        });
        continue;
      }

      const minutesSinceScheduled = currentMinutes - expected.scheduledMinutes;
      const exceptionThresholdMinutes = resolveAutoMissingExceptionThresholdMinutes(
        expected.eventType,
        escalation
      );

      if (
        expectedPunchRequiresMorningPunchIn(expected.eventType) &&
        !hasEmployeeMorningPresenceForDay({
          events: existingEvents,
          currentState,
        })
      ) {
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          phase: "skipped",
          reason: "no_morning_punch_in",
        });
        continue;
      }

      if (minutesSinceScheduled < watchMinutes && expected.eventType !== "quart_debut") {
        continue;
      }

      if (
        !isExpectedPunchStillMissing({
          expectedEventType: expected.eventType,
          events: existingEvents,
          currentState,
        })
      ) {
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          phase: "skipped",
          reason: "already_punched",
        });
        continue;
      }

      if (minutesSinceScheduled < exceptionThresholdMinutes) {
        if (expected.eventType !== "quart_debut" && minutesSinceScheduled >= watchMinutes) {
          console.info("[horodateur-missing-expected-punch] watch", {
            employeeId: employee.employeeId,
            workDate,
            eventType: expected.eventType,
            minutesSinceScheduled,
            watchMinutes,
          });
          processed.push({
            employeeId: employee.employeeId,
            eventType: expected.eventType,
            phase: "watch",
          });
        }
        continue;
      }

      if (expected.eventType === "quart_debut" && latenessNotification) {
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          phase: "skipped",
          reason: "lateness_notification_active",
        });
        continue;
      }

      const existingException = findAutoMissingExpectedPunchException({
        exceptions: pendingExceptionsToday,
        eventType: expected.eventType,
        workDate,
      });

      if (
        minutesSinceScheduled >= priorityMinutes &&
        existingException
      ) {
        if (existingException.reason_label !== MISSING_EXPECTED_PUNCH_PRIORITY_REASON_LABEL) {
          await updateExceptionEscalationFields({
            exceptionId: existingException.id,
            impactMinutes: minutesSinceScheduled,
            reasonLabel: MISSING_EXPECTED_PUNCH_PRIORITY_REASON_LABEL,
            details: appendSmsDeclaration(
              formatAutoMissingExpectedPunchDetails({
                eventType: expected.eventType,
                workDate,
                scheduledLabel: expected.scheduledLabel,
                priority: true,
                priorityMinutes,
              }),
              existingException.details
            ),
          });

          console.info("[horodateur-missing-expected-punch] priority_escalated", {
            employeeId: employee.employeeId,
            workDate,
            eventType: expected.eventType,
            exceptionId: existingException.id,
            minutesSinceScheduled,
          });
        }

        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          phase: "priority_escalated",
        });
        continue;
      }

      if (existingException) {
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          phase: "skipped",
          reason: "exception_exists",
        });
        continue;
      }

      let authUserId: string;
      try {
        authUserId = requireEmployeeAuthUserId(employee);
      } catch {
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          phase: "skipped",
          reason: "missing_auth_user",
        });
        continue;
      }

      let companyContext;
      try {
        companyContext = requireCompanyContext(null, employee);
      } catch {
        processed.push({
          employeeId: employee.employeeId,
          eventType: expected.eventType,
          phase: "skipped",
          reason: "missing_company_context",
        });
        continue;
      }

      const recordedDeclaration = employee.organizationId
        ? await loadSmsDeclarationLine({
            organizationId: employee.organizationId,
            employeeId: employee.employeeId,
            eventType: expected.eventType,
            workDate,
          })
        : null;
      const missingDetails = appendSmsDeclaration(
        formatAutoMissingExpectedPunchDetails({
          eventType: expected.eventType,
          workDate,
          scheduledLabel: expected.scheduledLabel,
        }),
        recordedDeclaration
      );
      const occurredAt = buildTorontoTimestamp(workDate, expected.scheduledLabel, now);
      const existingShift = await getShiftByEmployeeAndWorkDate(employee.employeeId, workDate);
      const eventDates = resolveEventDates(occurredAt);

      const event = await insertHorodateurEvent({
        userId: authUserId,
        employeeId: employee.employeeId,
        occurredAt,
        workDate: eventDates.workDate,
        weekStartDate: eventDates.weekStartDate,
        eventType: expected.eventType,
        actorUserId: null,
        actorRole: "systeme",
        sourceKind: "automatique",
        companyContext,
        note: missingDetails,
        relatedEventId: null,
        isManualCorrection: false,
        status: "en_attente",
        requiresApproval: true,
        exceptionCode: "missing_punch_adjustment",
        approvalNote: "Punch attendu manquant — détection automatique.",
      });

      const exception = await insertException({
        employeeId: employee.employeeId,
        shiftId: existingShift?.id ?? null,
        sourceEventId: event.id,
        exceptionType: "missing_punch_adjustment",
        reasonLabel: MISSING_EXPECTED_PUNCH_REASON_LABEL,
        details: missingDetails,
        impactMinutes: minutesSinceScheduled,
        requestedByUserId: null,
      });

      await recomputeShiftForDate(employee.employeeId, workDate);
      await recomputeCurrentState(employee.employeeId);

      pendingExceptionsToday.push(exception);

      console.info("[horodateur-missing-expected-punch] exception_created", {
        employeeId: employee.employeeId,
        workDate,
        eventType: expected.eventType,
        eventId: event.id,
        exceptionId: exception.id,
        minutesSinceScheduled,
      });

      processed.push({
        employeeId: employee.employeeId,
        eventType: expected.eventType,
        phase: "exception_created",
      });
    }
  }

  return {
    workDate,
    processedCount: processed.length,
    processed,
    watchMinutes,
    exceptionMinutes,
    priorityMinutes,
    reminderDelayMinutes: escalation.reminderMinutes,
  };
}

export async function recomputeCurrentState(
  employeeId: number,
  options?: { persist?: boolean }
) {
  const approvedEvents = await listEventsForEmployee({
    employeeId,
    statuses: ["normal", "approuve"],
  });
  const employeeForState = await getEmployeeById(employeeId);
  const ignorePaidBreakPunches = Boolean(employeeForState?.pausePaid);
  const pendingOperationalEvents = (
    await listEventsForEmployee({
      employeeId,
      statuses: ["en_attente"],
    })
  ).filter((event) => {
    if (!isOperationalPendingEvent(event)) {
      return false;
    }
    if (ignorePaidBreakPunches) {
      const c = toCanonicalEventType(event.event_type);
      if (c === "break_start" || c === "break_end") {
        return false;
      }
    }
    return true;
  });

  const sortEventsForState = (events: HorodateurPhase1EventRecord[]) =>
    [...events].sort((left, right) => {
      const leftAt = getEventOccurredAt(left);
      const rightAt = getEventOccurredAt(right);
      if (!leftAt && !rightAt) {
        return String(left.id).localeCompare(String(right.id));
      }
      if (!leftAt) return -1;
      if (!rightAt) return 1;
      const delta = new Date(leftAt).getTime() - new Date(rightAt).getTime();
      if (delta !== 0) return delta;
      if (left.status !== right.status) {
        return left.status === "en_attente" ? 1 : -1;
      }
      return String(left.id).localeCompare(String(right.id));
    });

  /**
   * Etat operationnel employe : une sortie en attente soumise par l'employe
   * ferme le quart cote interface. Une fin automatique en attente, creee par
   * l'escalade des punchs manquants, reste ignoree pour ne pas ecraser un
   * quart ouvert par « termine ». La paie reste calculee uniquement sur
   * normal / approuve (recomputeShiftForDate).
   */
  const livePendingOperationalEvents = pendingOperationalEvents.filter(
    (event) =>
      !isAutomaticMissingPendingPunchOut(event) &&
      !isAutomaticMissingPendingPunchIn(event)
  );
  /**
   * Métadonnées du dernier événement : même exclusion que l'état opérationnel.
   * Une fin automatique plus tardive ne doit pas devenir last_event_id, sinon
   * la relecture du pointage refuse la vraie sortie déjà enregistrée.
   */
  const metadataEvents = sortEventsForState([
    ...approvedEvents,
    ...livePendingOperationalEvents,
  ]);
  const pendingPunchOutEvents = livePendingOperationalEvents.filter(
    (event) => toCanonicalEventType(event.event_type) === "punch_out"
  );
  const nowIso = new Date().toISOString();
  const calendarWorkDate = getLocalWorkDate(nowIso);
  const operationalState = resolveLivePreferredOperationalState({
    approvedEvents,
    pendingOperationalEvents: livePendingOperationalEvents,
    calendarWorkDate,
    ignorePaidBreakPunches,
  });
  const payrollState = computeStateFromEventTimeline(
    sortEventsForState(approvedEvents),
    { ignorePaidBreakPunches }
  );

  const lastEvent =
    metadataEvents.length > 0
      ? metadataEvents[metadataEvents.length - 1]
      : getLastApprovedEvent(approvedEvents);
  const pendingExceptionsCount = await countPendingExceptionsForEmployee(employeeId);

  const openWorkDate = resolveActiveOpenShiftWorkDate(approvedEvents);
  const calendarDayOpenPunch = hasCalendarDayOpenPunch({
    approvedEvents,
    pendingEvents: pendingOperationalEvents,
    calendarWorkDate,
  });
  const staleOpenShift =
    isQuarterActiveState(operationalState.currentState) &&
    !calendarDayOpenPunch &&
    !isContinuableOpenShift({
      openWorkDate,
      calendarWorkDate,
      openShiftStartAt: resolveOpenShiftStartAt(approvedEvents),
      occurredAt: nowIso,
    });

  const staleCompletedShift = isStaleCompletedShift({
    operationalState: operationalState.currentState,
    approvedEvents,
    pendingEvents: livePendingOperationalEvents,
    calendarWorkDate,
  });
  const currentState: HorodateurPhase1StateKind =
    staleOpenShift || staleCompletedShift
      ? "hors_quart"
      : operationalState.currentState;
  const activeShiftStartEventId = staleOpenShift
    ? null
    : operationalState.activeShiftStartEventId;
  const activePauseStartEventId = staleOpenShift
    ? null
    : operationalState.activePauseStartEventId;
  const activeDinnerStartEventId = staleOpenShift
    ? null
    : operationalState.activeDinnerStartEventId;
  const hasSequenceAnomaly =
    operationalState.hasSequenceAnomaly || staleOpenShift;

  if (
    payrollState.currentState !== operationalState.currentState &&
    pendingPunchOutEvents.length > 0
  ) {
    console.info("[horodateur-live]", "operational_state_closed_by_pending_punch_out", {
      employeeId,
      operationalState: operationalState.currentState,
      payrollState: payrollState.currentState,
      pendingPunchOutCount: pendingPunchOutEvents.length,
    });
  }

  const activeShift =
    (lastEvent?.work_date ?? getEventOccurredAt(lastEvent))
      ? await getShiftByEmployeeAndWorkDate(
          employeeId,
          lastEvent?.work_date ??
            getLocalWorkDate(getEventOccurredAt(lastEvent) ?? new Date().toISOString())
        )
      : null;

  if (
    pendingOperationalEvents.length > 0 &&
    lastEvent?.status === "en_attente" &&
    isQuarterActiveState(currentState)
  ) {
    console.info("[horodateur-live]", "live_status_from_pending_exception", {
      employeeId,
      state: currentState,
      eventType: lastEvent.event_type,
      pendingCount: pendingOperationalEvents.length,
    });
  }

  const nextState: HorodateurPhase1CurrentStateRecord = {
    employee_id: employeeId,
    organization_id: employeeForState?.organizationId ?? undefined,
    organization_company_id:
      employeeForState?.organizationCompanyId ?? undefined,
    current_state: currentState,
    active_shift_id:
      currentState === "en_quart" ||
      currentState === "en_pause" ||
      currentState === "en_diner"
        ? activeShift?.id ?? null
        : null,
    active_shift_start_event_id: activeShiftStartEventId,
    active_pause_start_event_id: activePauseStartEventId,
    active_dinner_start_event_id: activeDinnerStartEventId,
    last_event_id: lastEvent?.id ?? null,
    last_event_type: lastEvent?.event_type ?? null,
    last_event_at: getEventOccurredAt(lastEvent),
    company_context: activeShift?.company_context ?? null,
    has_open_exception: pendingExceptionsCount > 0 || hasSequenceAnomaly,
  };

  if (options?.persist === false) {
    return nextState;
  }

  return upsertCurrentState(nextState);
}

function isQuarterActiveState(state: HorodateurPhase1StateKind) {
  return state === "en_quart" || state === "en_pause" || state === "en_diner";
}

function isOperationalPendingEvent(event: HorodateurPhase1EventRecord) {
  if (event.status !== "en_attente") {
    return false;
  }
  const canonical = toCanonicalEventType(event.event_type);
  return (
    canonical === "punch_in" ||
    canonical === "punch_out" ||
    canonical === "break_start" ||
    canonical === "break_end" ||
    canonical === "meal_start" ||
    canonical === "meal_end" ||
    canonical === "terrain_start" ||
    canonical === "terrain_end"
  );
}

function resolveBreakLimitMinutes(employee: HorodateurPhase1EmployeeProfile) {
  return Math.max(
    SHIFT_RECOMPUTE_DEFAULT_MAX_BREAK_MINUTES,
    Math.max(1, employee.pauseMinutes || 0) * 3
  );
}

function resolveMealLimitMinutes(employee: HorodateurPhase1EmployeeProfile) {
  return Math.max(
    SHIFT_RECOMPUTE_DEFAULT_MAX_MEAL_MINUTES,
    Math.max(1, employee.lunchMinutes || 0) * 3
  );
}

const SERVICE_ENGLISH_SHIFT_END_TYPES = new Set(["clock_out", "shift_end"]);

function isServiceEnglishShiftEnd(eventType: string) {
  return SERVICE_ENGLISH_SHIFT_END_TYPES.has(eventType);
}

function payrollMachineOrderAt(event: HorodateurPhase1EventRecord) {
  if (isServiceEnglishShiftEnd(String(event.event_type))) {
    return event.event_time ?? getEventOccurredAt(event);
  }
  return getEventOccurredAt(event);
}

export async function recomputeShiftForDate(
  employeeId: number,
  workDate: string,
  options?: { persist?: boolean }
) {
  const employee = await resolveEmployeeById(employeeId);
  const approvedEvents = await listEventsForEmployee({
    employeeId,
    workDate,
    statuses: ["normal", "approuve"],
  });
  const allExceptions = await listExceptionsForShift({ employeeId, workDate });
  const existingShift = await getShiftByEmployeeAndWorkDate(employeeId, workDate);

  const orderedEvents = approvedEvents
    .slice()
    .sort((left, right) => {
      const leftAt = payrollMachineOrderAt(left);
      const rightAt = payrollMachineOrderAt(right);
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
      return String(left.id).localeCompare(String(right.id));
    });
  const lastOccurredAt =
    getEventOccurredAt(orderedEvents[orderedEvents.length - 1]) ?? null;

  let shiftStartAt: string | null = null;
  let shiftEndAt: string | null = null;
  let openSegmentStartAt: string | null = null;
  let workSegmentStartAt: string | null = null;
  let pauseStartAt: string | null = null;
  let dinnerStartAt: string | null = null;
  let terrainStartAt: string | null = null;
  let paidBreakMinutes = 0;
  let unpaidBreakMinutes = 0;
  let unpaidLunchMinutes = 0;
  let workedMinutes = 0;
  let segmentPayableStartAt: string | null = null;
  let segmentUnpaidLunchMinutes = 0;
  let segmentUnpaidBreakMinutes = 0;
  const anomalies: string[] = [];
  let state: HorodateurPhase1StateKind = "hors_quart";

  const addClosedBreak = (startAt: string, endAt: string) => {
    const duration = officialElapsedMinutes(startAt, endAt);
    if (employee.pausePaid) {
      paidBreakMinutes += duration;
      return duration;
    }
    unpaidBreakMinutes += duration;
    segmentUnpaidBreakMinutes += duration;
    return duration;
  };

  const addClosedLunch = (startAt: string, endAt: string) => {
    const duration = officialElapsedMinutes(startAt, endAt);
    if (employee.lunchPaid) {
      return duration;
    }
    unpaidLunchMinutes += duration;
    segmentUnpaidLunchMinutes += duration;
    return duration;
  };

  const beginPayableSegment = (payableStartAt: string) => {
    segmentPayableStartAt = payableStartAt;
    segmentUnpaidLunchMinutes = 0;
    segmentUnpaidBreakMinutes = 0;
  };

  const closeOpenSegment = (exitAt: string) => {
    const segmentStartMs = openSegmentStartAt
      ? new Date(openSegmentStartAt).getTime()
      : null;
    const exitMs = new Date(exitAt).getTime();
    if (
      !shiftStartAt ||
      !openSegmentStartAt ||
      shiftEndAt ||
      segmentStartMs == null ||
      !Number.isFinite(segmentStartMs) ||
      !Number.isFinite(exitMs) ||
      exitMs < segmentStartMs ||
      (state !== "en_quart" && state !== "en_pause" && state !== "en_diner")
    ) {
      return false;
    }

    shiftEndAt = exitAt;

    if (state === "en_pause" && pauseStartAt) {
      addClosedBreak(pauseStartAt, exitAt);
      anomalies.push("punch_out pendant pause active (missing break_end).");
    } else if (state === "en_diner" && dinnerStartAt) {
      addClosedLunch(dinnerStartAt, exitAt);
      anomalies.push("punch_out pendant diner actif (missing meal_end).");
    }

    if (segmentPayableStartAt) {
      const span = officialElapsedMinutes(segmentPayableStartAt, exitAt);
      workedMinutes += Math.max(
        0,
        span - segmentUnpaidLunchMinutes - segmentUnpaidBreakMinutes
      );
    }

    workSegmentStartAt = null;
    openSegmentStartAt = null;
    segmentPayableStartAt = null;
    segmentUnpaidLunchMinutes = 0;
    segmentUnpaidBreakMinutes = 0;
    pauseStartAt = null;
    dinnerStartAt = null;
    terrainStartAt = null;
    state = "termine";
    return true;
  };

  for (const event of orderedEvents) {
    const eventOccurredAt = getEventOccurredAt(event);
    const canonicalEventType = toCanonicalEventType(event.event_type);

    if (!eventOccurredAt) {
      anomalies.push(`Evenement ${event.event_type} sans horodatage exploitable.`);
      continue;
    }

    if (isServiceEnglishShiftEnd(String(event.event_type))) {
      const exitAt = event.event_time ?? null;
      if (exitAt) {
        closeOpenSegment(exitAt);
      }
      continue;
    }

    if (!canonicalEventType) {
      anomalies.push(`Evenement ${event.event_type} non reconnu.`);
      continue;
    }

    if (shouldIgnorePaidOperationalEvent(employee, canonicalEventType)) {
      continue;
    }

    if (shouldTreatApprovedEventAsShiftStart(event, orderedEvents)) {
      if (shiftStartAt && shiftEndAt && state === "termine") {
        shiftEndAt = null;
        openSegmentStartAt = eventOccurredAt;
        workSegmentStartAt = resolvePayableWorkSegmentStartAt({
          punchInOccurredAt: eventOccurredAt,
          workDate,
          scheduleStart: employee.scheduleStart,
        });
        beginPayableSegment(workSegmentStartAt);
        state = "en_quart";
        continue;
      }

      if (!shiftStartAt) {
        shiftStartAt = eventOccurredAt;
        openSegmentStartAt = eventOccurredAt;
        workSegmentStartAt = resolvePayableWorkSegmentStartAt({
          punchInOccurredAt: eventOccurredAt,
          workDate,
          scheduleStart: employee.scheduleStart,
        });
        beginPayableSegment(workSegmentStartAt);
        state = "en_quart";
      } else if (!shiftEndAt) {
        anomalies.push("Double punch_in detecte (overlap / missing_punch_out).");
      } else {
        anomalies.push("Double punch_in detecte (sequence inattendue).");
      }
      continue;
    }

    if (canonicalEventType === "retroactive_entry") {
      anomalies.push("Entree retroactive detectee (review recommandee).");
      continue;
    }

    if (canonicalEventType === "break_start") {
      if (state !== "en_quart" || !workSegmentStartAt) {
        anomalies.push("break_start sans quart actif.");
      } else {
        workSegmentStartAt = null;
        pauseStartAt = eventOccurredAt;
        state = "en_pause";
      }
      continue;
    }

    if (canonicalEventType === "break_end") {
      if (state !== "en_pause" || !pauseStartAt) {
        anomalies.push("break_end sans break_start.");
      } else {
        const duration = addClosedBreak(pauseStartAt, eventOccurredAt);
        if (duration > resolveBreakLimitMinutes(employee)) {
          anomalies.push("Pause excessive detectee.");
        }
        workSegmentStartAt = eventOccurredAt;
        pauseStartAt = null;
        state = "en_quart";
      }
      continue;
    }

    if (canonicalEventType === "meal_start") {
      if (state !== "en_quart" || !workSegmentStartAt) {
        anomalies.push("meal_start sans quart actif.");
      } else {
        workSegmentStartAt = null;
        dinnerStartAt = eventOccurredAt;
        state = "en_diner";
      }
      continue;
    }

    if (canonicalEventType === "meal_end") {
      if (state !== "en_diner" || !dinnerStartAt) {
        anomalies.push("meal_end sans meal_start.");
      } else {
        const duration = addClosedLunch(dinnerStartAt, eventOccurredAt);
        if (duration > resolveMealLimitMinutes(employee)) {
          anomalies.push("Pause repas excessive detectee.");
        }
        workSegmentStartAt = eventOccurredAt;
        dinnerStartAt = null;
        state = "en_quart";
      }
      continue;
    }

    if (canonicalEventType === "terrain_start") {
      if (!isQuarterActiveState(state)) {
        anomalies.push("terrain_start hors quart actif.");
      }
      if (terrainStartAt) {
        anomalies.push("terrain_start en chevauchement.");
      } else {
        terrainStartAt = eventOccurredAt;
      }
      continue;
    }

    if (canonicalEventType === "terrain_end") {
      if (!terrainStartAt) {
        anomalies.push("terrain_end sans terrain_start.");
      } else {
        terrainStartAt = null;
      }
      continue;
    }

    if (canonicalEventType === "manual_correction") {
      if (process.env.NODE_ENV === "development") {
        console.info("[horodateur-calc-skipped-event]", {
          eventId: event.id,
          eventType: event.event_type,
          source: event.source_kind ?? null,
          reason: "manual_correction_not_counted_in_shift_math",
        });
      }
      anomalies.push("Correction manuelle detectee (review recommandee).");
      continue;
    }

    if (canonicalEventType === "punch_out") {
      if (!closeOpenSegment(eventOccurredAt) && !shiftStartAt) {
        anomalies.push("punch_out sans punch_in.");
        state = "termine";
      }
      continue;
    }
  }

  if (!shiftStartAt && orderedEvents.length > 0) {
    anomalies.push("Aucun debut de quart approuve n a ete trouve.");
  }

  if (pauseStartAt) {
    anomalies.push("Pause ouverte non terminee.");
  }

  if (dinnerStartAt) {
    anomalies.push("Diner ouvert non termine.");
  }

  if (terrainStartAt) {
    anomalies.push("Incoherence terrain: terrain_start sans terrain_end.");
  }

  if (shiftStartAt && !shiftEndAt) {
    anomalies.push("Quart incomplet: missing_punch_out.");
  }

  const pendingExceptions = allExceptions.filter(
    (item) => item.status === "en_attente"
  );
  const approvedExceptions = allExceptions.filter(
    (item) => item.status === "approuve" || item.status === "modifie"
  );
  const pendingExceptionMinutes = pendingExceptions.reduce(
    (sum, item) => sum + Math.max(0, item.impact_minutes ?? 0),
    0
  );
  const approvedExceptionMinutes = approvedExceptions.reduce(
    (sum, item) => sum + resolveApprovedExceptionPayableMinutes(item),
    0
  );
  const grossMinutes =
    shiftStartAt && (shiftEndAt ?? lastOccurredAt)
      ? officialElapsedMinutes(shiftStartAt, shiftEndAt ?? (lastOccurredAt as string))
      : 0;
  const payableMinutes = computeShiftPayableMinutes({
    workedMinutes,
    unpaidBreakMinutes,
    unpaidLunchMinutes,
    approvedExceptionMinutes,
  });
  const companyContext = resolveCompanyContextForShift(
    approvedEvents,
    existingShift?.company_context ?? employee.primaryCompany
  );

  if (!companyContext) {
    throw new HorodateurPhase1Error(
      "Impossible de determiner la compagnie du quart.",
      {
        code: "missing_shift_company_context",
        status: 500,
      }
    );
  }

  const computedShift: HorodateurPhase1ShiftRecord = {
    id: existingShift?.id ?? crypto.randomUUID(),
    employee_id: employeeId,
    organization_id: employee.organizationId ?? undefined,
    organization_company_id: employee.organizationCompanyId ?? undefined,
    work_date: workDate,
    week_start_date: getWeekStartDate(`${workDate}T12:00:00Z`),
    company_context: companyContext,
    shift_start_at: shiftStartAt,
    shift_end_at: shiftEndAt,
    gross_minutes: grossMinutes,
    paid_break_minutes: paidBreakMinutes,
    unpaid_break_minutes: unpaidBreakMinutes,
    unpaid_lunch_minutes: unpaidLunchMinutes,
    worked_minutes: workedMinutes,
    payable_minutes: payableMinutes,
    approved_exception_minutes: approvedExceptionMinutes,
    pending_exception_minutes: pendingExceptionMinutes,
    anomalies_count: anomalies.length,
    status: resolveShiftStatus({
      hasPendingExceptions: pendingExceptions.length > 0,
      isOpen: !shiftEndAt,
      anomaliesCount: anomalies.length,
    }),
    last_recomputed_at: new Date().toISOString(),
  };

  if (options?.persist === false) {
    return computedShift;
  }

  const shift = await upsertShift(computedShift);

  await Promise.all(
    pendingExceptions.map((item) => attachShiftToException(item.id, shift.id))
  );

  if (pendingExceptionMinutes > 0) {
    console.info("[horodateur-shift]", "pending_total_calculated", {
      employeeId,
      workDate,
      pendingExceptionMinutes,
      approvedExceptionMinutes,
      workedMinutes,
      payableMinutes,
      shiftStatus: shift.status,
    });
    console.info("[horodateur-shift]", "payable_total_excludes_pending", {
      employeeId,
      workDate,
      payableMinutes,
      pendingExceptionMinutes,
      formula:
        "payable = worked_segments + payable_approved_exception (automatic missing-punch detection delay excluded unless approved_minutes is set; unpaid break/lunch already excluded from worked)",
    });
  }

  return shift;
}

type EmployeeOperationalPunchInsertContext = {
  employee: HorodateurPhase1EmployeeProfile;
  actorUserId: string;
  occurredAt: string;
  note?: string | null;
  companyContext: AccountRequestCompany;
  sourceKind: HorodateurPhase1InsertEventInput["sourceKind"];
  punchTrace?: {
    punchSource: string;
    punchZoneKey: string | null;
    punchZoneId: string | null;
    zoneValidated: boolean;
    gpsLatitude: number | null;
    gpsLongitude: number | null;
    workCompanyKey: string | null;
    employerCompanyKey: string | null;
  };
  webGps?: {
    latitude: number;
    longitude: number;
    zoneValidated: boolean;
    matchedBaseName: string | null;
  };
};

function buildApprovedOperationalClassification(details: string) {
  return {
    status: "normal" as const,
    requiresApproval: false,
    exceptionType: null,
    reasonLabel: null,
    details,
  };
}

async function insertEmployeeOperationalPunchEvent(
  options: EmployeeOperationalPunchInsertContext & {
    eventType: HorodateurPhase1InsertEventInput["eventType"];
    currentState: HorodateurPhase1CurrentStateRecord | null;
    latestApprovedEvents: HorodateurPhase1EventRecord[];
    allApprovedEvents?: HorodateurPhase1EventRecord[];
    forceApprovedClose?: boolean;
  }
): Promise<HorodateurPhase1EventRecord> {
  const classification = options.forceApprovedClose
    ? buildApprovedOperationalClassification(
        options.eventType === "break_end"
          ? "Fermeture automatique de la pause avant la sortie."
          : "Fermeture automatique du repas avant la sortie."
      )
    : classifyEventPhase1({
        employee: options.employee,
        currentState: options.currentState,
        latestApprovedEvents: options.latestApprovedEvents,
        eventType: options.eventType,
        occurredAt: options.occurredAt,
        actorRole: "employe",
        note: options.note,
      });

  const pt = options.punchTrace;
  const wg = options.webGps;
  const workDate = resolveOperationalWorkDate({
    eventType: options.eventType,
    occurredAt: options.occurredAt,
    approvedEvents:
      options.allApprovedEvents ?? options.latestApprovedEvents,
  });

  return insertHorodateurEvent({
    userId: requireEmployeeAuthUserId(options.employee),
    employeeId: options.employee.employeeId,
    occurredAt: options.occurredAt,
    workDate,
    weekStartDate: getWeekStartDate(`${workDate}T12:00:00Z`),
    eventType: options.eventType,
    actorUserId: options.actorUserId,
    actorRole: "employe",
    sourceKind: options.sourceKind,
    companyContext: options.companyContext,
    note: options.note,
    isManualCorrection: false,
    status: classification.status,
    requiresApproval: classification.requiresApproval,
    exceptionCode: classification.exceptionType,
    approvalNote: classification.details,
    ...(pt
      ? {
          punchSource: pt.punchSource,
          punchZoneKey: pt.punchZoneKey,
          punchZoneId: pt.punchZoneId,
          zoneValidated: pt.zoneValidated,
          gpsLatitude: pt.gpsLatitude,
          gpsLongitude: pt.gpsLongitude,
          workCompanyKey: pt.workCompanyKey,
          employerCompanyKey: pt.employerCompanyKey,
        }
      : wg
        ? {
            punchSource: "employe_web",
            punchZoneKey: wg.matchedBaseName,
            zoneValidated: wg.zoneValidated,
            gpsLatitude: wg.latitude,
            gpsLongitude: wg.longitude,
            workCompanyKey: options.companyContext,
            employerCompanyKey: options.employee.primaryCompany,
          }
        : {}),
  });
}

/**
 * Ferme pause ou repas ouvert avant une sortie pour que punch_out soit en en_quart
 * et que le recalcul du quart compte la fin de segment.
 */
async function closeOpenPauseOrMealBeforePunchOut(
  options: EmployeeOperationalPunchInsertContext & {
    currentState: HorodateurPhase1CurrentStateRecord | null;
    latestApprovedEvents: HorodateurPhase1EventRecord[];
    allApprovedEvents?: HorodateurPhase1EventRecord[];
  }
): Promise<HorodateurPhase1EventRecord[]> {
  const resolvedState = resolveInitialCurrentState(options.currentState);
  const created: HorodateurPhase1EventRecord[] = [];

  if (resolvedState === "en_pause") {
    if (options.employee.pausePaid) {
      return created;
    }
    const breakEnd = await insertEmployeeOperationalPunchEvent({
      ...options,
      eventType: "break_end",
      forceApprovedClose: true,
    });
    created.push(breakEnd);
    console.info("[horodateur-punch-out]", "auto_break_end_before_punch_out", {
      employeeId: options.employee.employeeId,
      eventId: breakEnd.id,
      occurredAt: options.occurredAt,
    });
    return created;
  }

  if (resolvedState === "en_diner") {
    if (options.employee.lunchPaid) {
      return created;
    }
    const mealEnd = await insertEmployeeOperationalPunchEvent({
      ...options,
      eventType: "meal_end",
      forceApprovedClose: true,
    });
    created.push(mealEnd);
    console.info("[horodateur-punch-out]", "auto_meal_end_before_punch_out", {
      employeeId: options.employee.employeeId,
      eventId: mealEnd.id,
      occurredAt: options.occurredAt,
    });
  }

  return created;
}

export async function createEmployeePunch(options: {
  actorUserId: string;
  organizationId?: string | null;
  eventType: HorodateurPhase1InsertEventInput["eventType"];
  occurredAt?: string;
  note?: string | null;
  companyContext?: AccountRequestCompany | null;
  relatedEventId?: string | null;
  /** Par défaut `employe` ; utiliser `qr` pour un scan QR. */
  sourceKind?: HorodateurPhase1InsertEventInput["sourceKind"];
  /** Traçabilité zone / GPS (punch QR). */
  punchTrace?: {
    punchSource: string;
    punchZoneKey: string | null;
    punchZoneId: string | null;
    zoneValidated: boolean;
    gpsLatitude: number | null;
    gpsLongitude: number | null;
    workCompanyKey: string | null;
    employerCompanyKey: string | null;
  };
  /** Position web horodateur (bases GPS entreprise). */
  webGps?: {
    latitude: number;
    longitude: number;
    zoneValidated: boolean;
    matchedBaseName: string | null;
  };
}) : Promise<HorodateurPhase1CreatePunchResult> {
  const occurredAt = options.occurredAt ?? new Date().toISOString();
  const canonicalType = toCanonicalEventType(options.eventType);
  console.info("[horodateur-punch-direction-debug] punch_received", {
    actorUserId: options.actorUserId,
    eventType: options.eventType,
    canonicalType,
    occurredAt,
    sourceKind: options.sourceKind ?? "employe",
  });
  const employee = await resolveEmployeeByAuthUserId(options.actorUserId, {
    organizationId: options.organizationId,
  });
  assertNoPaidBreakOperationalPunch(employee, options.eventType);

  const companyContext = requireCompanyContext(
    options.companyContext,
    employee
  );
  const sourceKind = options.sourceKind ?? "employe";
  const pt = options.punchTrace;
  const wg = options.webGps;
  const calendarWorkDate = getLocalWorkDate(occurredAt);

  let currentState = await getCurrentStateByEmployeeId(employee.employeeId);
  const allApprovedEvents = await listEventsForEmployee({
    employeeId: employee.employeeId,
    statuses: ["normal", "approuve"],
  });
  const workDate = resolveOperationalWorkDate({
    eventType: options.eventType,
    occurredAt,
    approvedEvents: allApprovedEvents,
  });
  const sameDayEvents = await listEventsForEmployee({
    employeeId: employee.employeeId,
    workDate,
  });
  const duplicatePunch = sameDayEvents.find(
    (event) =>
      !isAutomaticMissingPendingPunchOut(event) &&
      toCanonicalEventType(event.event_type) === canonicalType &&
      isDuplicatePunchWithinWindow({
        existingOccurredAt: getEventOccurredAt(event),
        candidateOccurredAt: occurredAt,
      })
  );
  if (duplicatePunch) {
    const shift = await recomputeShiftForDate(employee.employeeId, workDate);
    const refreshedState = await recomputeCurrentState(employee.employeeId);
    return {
      event: duplicatePunch,
      exception: null,
      currentState: refreshedState,
      shift,
      alreadySubmitted: true,
      alreadySubmittedMessage: "Ce pointage a déjà été enregistré.",
    };
  }
  const effectiveSchedule = await resolveEffectiveHorodateurScheduleForDate(
    employee,
    // Day-off gate is calendar-based for punch_in; continuation uses open shift date.
    canonicalType === "punch_in" ? calendarWorkDate : workDate
  );

  if (canonicalType === "punch_in") {
    const dayAuthorization = evaluatePunchInDayAuthorization({
      employee,
      occurredAtIso: occurredAt,
      effectiveSchedule,
    });
    if (!dayAuthorization.authorized) {
      throw new HorodateurPhase1Error(
        dayAuthorization.code === "approved_schedule_day_off"
          ? "Entree indisponible : une exception d horaire approuvee indique que vous ne travaillez pas aujourd hui."
          : "Entree indisponible : cette journee n est pas une journee de travail planifiee.",
        {
          code: dayAuthorization.code,
          status: 409,
        }
      );
    }
  }

  const scheduleEmployee = profileForScheduleValidation(employee, effectiveSchedule);

  if (canonicalType === "punch_out") {
    const existingPendingPunchOut = await findActivePendingPunchOutForEmployee(
      employee.employeeId
    );
    if (existingPendingPunchOut) {
      return resolveAlreadySubmittedPunchOutResult({
        employee,
        pendingEvent: existingPendingPunchOut,
      });
    }
  }

  let latestApprovedEvents = await listEventsForEmployee({
    employeeId: employee.employeeId,
    workDate,
    statuses: ["normal", "approuve"],
  });
  const pendingPunchOutEvents = (
    await listEventsForEmployee({
      employeeId: employee.employeeId,
      statuses: ["en_attente"],
    })
  ).filter(
    (event) =>
      toCanonicalEventType(event.event_type) === "punch_out" &&
      !isAutomaticMissingPendingPunchOut(event)
  );

  if (canonicalType === "punch_out") {
    // Un état « terminé » persisté par une ancienne fin automatique ne doit
    // pas classer la vraie sortie comme une transition invalide.
    currentState = await recomputeCurrentState(employee.employeeId);
    const autoClosed = await closeOpenPauseOrMealBeforePunchOut({
      employee,
      actorUserId: options.actorUserId,
      occurredAt,
      note: options.note,
      companyContext,
      sourceKind,
      punchTrace: pt,
      webGps: wg,
      currentState,
      latestApprovedEvents,
      allApprovedEvents,
    });

    if (autoClosed.length > 0) {
      currentState = await recomputeCurrentState(employee.employeeId);
      latestApprovedEvents = await listEventsForEmployee({
        employeeId: employee.employeeId,
        workDate,
        statuses: ["normal", "approuve"],
      });
    }
  }

  let classification = classifyEventPhase1({
    employee: scheduleEmployee,
    currentState,
    latestApprovedEvents,
    allApprovedEvents,
    pendingPunchOutEvents,
    eventType: options.eventType,
    occurredAt,
    actorRole: "employe",
    note: options.note,
  });

  const forceLateStartException = shouldForceLateStartShiftException();

  if (forceLateStartException) {
    classification = buildLateStartExceptionClassification({
      employee: scheduleEmployee,
      occurredAt,
      note: options.note,
    });
    console.info("[horodateur-exception]", "late_start_forced_pending_exception", {
      employeeId: employee.employeeId,
      occurredAt,
      scheduleStart: employee.scheduleStart,
    });
  }

  const event = await insertHorodateurEvent({
    userId: requireEmployeeAuthUserId(employee),
    employeeId: employee.employeeId,
    occurredAt,
    workDate,
    weekStartDate: getWeekStartDate(`${workDate}T12:00:00Z`),
    eventType: options.eventType,
    actorUserId: options.actorUserId,
    actorRole: "employe",
    sourceKind,
    companyContext,
    note: options.note,
    relatedEventId: options.relatedEventId,
    isManualCorrection: false,
    status: classification.status,
    requiresApproval: classification.requiresApproval,
    exceptionCode: classification.exceptionType,
    approvalNote: classification.details,
    ...(pt
      ? {
          punchSource: pt.punchSource,
          punchZoneKey: pt.punchZoneKey,
          punchZoneId: pt.punchZoneId,
          zoneValidated: pt.zoneValidated,
          gpsLatitude: pt.gpsLatitude,
          gpsLongitude: pt.gpsLongitude,
          workCompanyKey: pt.workCompanyKey,
          employerCompanyKey: pt.employerCompanyKey,
        }
      : wg
        ? {
            punchSource: "employe_web",
            punchZoneKey: wg.matchedBaseName,
            zoneValidated: wg.zoneValidated,
            gpsLatitude: wg.latitude,
            gpsLongitude: wg.longitude,
            workCompanyKey: companyContext,
            employerCompanyKey: employee.primaryCompany,
          }
        : {}),
  });

  let exception: HorodateurPhase1ExceptionRecord | null = null;

  if (classification.requiresApproval && classification.exceptionType) {
    console.info("[horodateur-exception]", "punch_exception_created", {
      employeeId: employee.employeeId,
      eventType: event.event_type,
      eventStatus: event.status,
      exceptionType: classification.exceptionType,
    });
    let impactMinutes = 0;
    if (
      forceLateStartException &&
      classification.exceptionType === "missing_punch_adjustment" &&
      employee.scheduleStart
    ) {
      const scheduledStartMinutes = getScheduledStartMinutes(employee.scheduleStart);
      if (scheduledStartMinutes != null) {
        impactMinutes = Math.max(
          0,
          getMinutesSinceLocalMidnight(occurredAt) -
            scheduledStartMinutes -
            Math.max(
              0,
              employee.toleranceBeforeStartMinutes ??
                HORODATEUR_DEFAULT_LATENESS_TOLERANCE_MINUTES
            )
        );
      }
    }

    exception = await createPendingExceptionForEvent({
      employeeId: employee.employeeId,
      event,
      requestedByUserId: options.actorUserId,
      reasonLabel: classification.reasonLabel ?? "Exception horodateur en attente",
      employeeNote: options.note,
      impactMinutes,
    });

    if (exception) {
      exception = await notifyDirectionOfPendingException({
        employee,
        exception,
        event,
      });
      const requestedCanonical = toCanonicalEventType(event.event_type);
      if (requestedCanonical === "punch_in") {
        console.info("[horodateur-exception]", "provisional_shift_started", {
          employeeId: employee.employeeId,
          eventId: event.id,
          occurredAt: getEventOccurredAt(event),
          exceptionId: exception.id,
        });
      } else if (requestedCanonical === "punch_out") {
        console.info("[horodateur-exception]", "provisional_shift_closed", {
          employeeId: employee.employeeId,
          eventId: event.id,
          occurredAt: getEventOccurredAt(event),
          exceptionId: exception.id,
        });
      }
    }
  }

  const shift = await recomputeShiftForDate(
    employee.employeeId,
    event.work_date ?? getLocalWorkDate(occurredAt)
  );
  const refreshedState = await recomputeCurrentState(employee.employeeId);

  await maybeNotifyDirectionOfHorodateurPunch({
    employee,
    event,
    exception,
    actorUserId: options.actorUserId,
  });

  await maybeNotifyEmployeeOfHorodateurPunch({
    employee,
    event,
    exception,
    actorUserId: options.actorUserId,
  });

  return {
    event,
    exception,
    currentState: refreshedState,
    shift,
  };
}

export async function createDirectionPunch(options: {
  actorUserId: string;
  organizationId: string;
  employeeId: number;
  eventType: HorodateurPhase1InsertEventInput["eventType"];
  occurredAt?: string;
  note: string;
  companyContext?: AccountRequestCompany | null;
  relatedEventId?: string | null;
  forcedExceptionType?: HorodateurPhase1ExceptionType | null;
}) : Promise<HorodateurPhase1CreatePunchResult> {
  const normalizedNote = String(options.note ?? "").trim();

  if (!normalizedNote) {
    throw new HorodateurPhase1Error(
      "Une note est obligatoire pour une action direction dans l horodateur.",
      {
        code: "direction_note_required",
        status: 400,
      }
    );
  }

  const occurredAt = options.occurredAt ?? new Date().toISOString();
  const employee = await resolveEmployeeByIdForOrganization(
    options.employeeId,
    options.organizationId
  );
  assertNoPaidBreakOperationalPunch(employee, options.eventType);
  const allApprovedEvents = await listEventsForEmployee({
    employeeId: employee.employeeId,
    statuses: ["normal", "approuve"],
  });
  const workDateForRecompute = resolveOperationalWorkDate({
    eventType: options.eventType,
    occurredAt,
    approvedEvents: allApprovedEvents,
  });
  const shiftBeforeDirectionAction =
    process.env.NODE_ENV === "development"
      ? await getShiftByEmployeeAndWorkDate(employee.employeeId, workDateForRecompute)
      : null;
  const currentState = await getCurrentStateByEmployeeId(employee.employeeId);
  const latestApprovedEvents = await listEventsForEmployee({
    employeeId: employee.employeeId,
    workDate: workDateForRecompute,
    statuses: ["normal", "approuve"],
  });
  const classification = classifyEventPhase1({
    employee,
    currentState,
    latestApprovedEvents,
    eventType: options.eventType,
    occurredAt,
    actorRole: "direction",
    note: normalizedNote,
    forcedExceptionType: options.forcedExceptionType ?? null,
  });
  const companyContext = requireCompanyContext(
    options.companyContext,
    employee
  );

  /** Même logique métier qu'un punch employé : seules les entrées « correction / rétroactif » sont des corrections manuelles. */
  const canonicalDirectionType = toCanonicalEventType(options.eventType);
  const isManualCorrectionEvent =
    canonicalDirectionType === "manual_correction" ||
    canonicalDirectionType === "retroactive_entry";

  const event = await insertHorodateurEvent({
    userId: requireEmployeeAuthUserId(employee),
    employeeId: employee.employeeId,
    occurredAt,
    workDate: workDateForRecompute,
    weekStartDate: getWeekStartDate(`${workDateForRecompute}T12:00:00Z`),
    eventType: options.eventType,
    actorUserId: options.actorUserId,
    actorRole: "direction",
    sourceKind: "direction",
    companyContext,
    note: normalizedNote,
    relatedEventId: options.relatedEventId,
    isManualCorrection: isManualCorrectionEvent,
    status: classification.status,
    requiresApproval: classification.requiresApproval,
    exceptionCode: classification.exceptionType,
    approvalNote: classification.details,
  });

  let exception: HorodateurPhase1ExceptionRecord | null = null;

  if (classification.requiresApproval && classification.exceptionType) {
    exception = await createPendingExceptionForEvent({
      employeeId: employee.employeeId,
      event,
      requestedByUserId: options.actorUserId,
      reasonLabel:
        classification.reasonLabel ??
        `Correction direction pour ${employee.fullName ?? `#${employee.employeeId}`}`,
      employeeNote: normalizedNote,
    });

    if (exception) {
      exception = await notifyDirectionOfPendingException({
        employee,
        exception,
        event,
      });
    }
  }

  const shift = await recomputeShiftForDate(employee.employeeId, workDateForRecompute);
  const refreshedState = await recomputeCurrentState(employee.employeeId);

  if (process.env.NODE_ENV === "development") {
    console.info("[direction-horodateur-action]", {
      employeeId: employee.employeeId,
      eventType: options.eventType,
      source: "direction",
      occurredAt,
      createdEventId: event.id,
      dayWorkedMinutesBefore: shiftBeforeDirectionAction?.worked_minutes ?? null,
      dayPayableMinutesBefore: shiftBeforeDirectionAction?.payable_minutes ?? null,
      dayWorkedMinutesAfter: shift.worked_minutes,
      dayPayableMinutesAfter: shift.payable_minutes,
    });
  }

  return {
    event,
    exception,
    currentState: refreshedState,
    shift,
  };
}

export type StaffRetroCorrectionRequestResult = {
  event: HorodateurPhase1EventRecord;
  exception: HorodateurPhase1ExceptionRecord;
  shift: HorodateurPhase1ShiftRecord;
  currentState: HorodateurPhase1CurrentStateRecord;
};

/**
 * Correction rétroactive manuelle direction/admin.
 * Création immédiate de l'événement et de l'exception « En attente admin » —
 * sans délai 5/10/15 min (réservé à la détection automatique).
 */
export async function createStaffRetroCorrectionRequest(options: {
  actorUserId: string;
  actorRole: "direction" | "admin";
  organizationId: string;
  employeeId: number;
  eventType: HorodateurPhase1InsertEventInput["eventType"];
  occurredAt: string;
  timeLabel: string;
  reason: string;
  companyContext?: AccountRequestCompany | null;
}): Promise<StaffRetroCorrectionRequestResult> {
  const normalizedReason = String(options.reason ?? "").trim();
  if (!normalizedReason) {
    throw new HorodateurPhase1Error(
      "Une raison est obligatoire pour une correction rétroactive.",
      { code: "retro_correction_reason_required", status: 400 }
    );
  }

  const employee = await resolveEmployeeByIdForOrganization(
    options.employeeId,
    options.organizationId
  );
  const retroGuard = await blockHorodateurOperationalWrite({
    organizationId: options.organizationId,
    incidentWorkDate: getLocalWorkDate(options.occurredAt),
    incidentAtIso: options.occurredAt,
  });
  if (!retroGuard.allowed) {
    throw new HorodateurPhase1Error(
      "Cette date est anterieure au cutover ou le verrou de maintenance est actif.",
      { code: retroGuard.reason ?? "before_operational_cutover", status: 409 }
    );
  }
  assertNoPaidBreakOperationalPunch(employee, options.eventType);
  const companyContext = requireCompanyContext(options.companyContext, employee);
  const workDate = getLocalWorkDate(options.occurredAt);
  const eventNote = composeStaffRetroCorrectionNote(normalizedReason);
  const exceptionDetails = formatStaffRetroCorrectionDetails({
    eventType: options.eventType as Parameters<
      typeof formatStaffRetroCorrectionDetails
    >[0]["eventType"],
    workDate,
    time: options.timeLabel,
    reason: normalizedReason,
  });

  const event = await insertHorodateurEvent({
    userId: requireEmployeeAuthUserId(employee),
    employeeId: employee.employeeId,
    occurredAt: options.occurredAt,
    ...resolveEventDates(options.occurredAt),
    eventType: options.eventType,
    actorUserId: options.actorUserId,
    actorRole: "direction",
    sourceKind: "direction",
    companyContext,
    note: eventNote,
    relatedEventId: null,
    isManualCorrection: false,
    status: "en_attente",
    requiresApproval: true,
    exceptionCode: "missing_punch_adjustment",
    approvalNote: "Correction rétroactive en attente d approbation admin.",
  });

  const existingShift = await getShiftByEmployeeAndWorkDate(employee.employeeId, workDate);

  const exception = await insertException({
    employeeId: employee.employeeId,
    shiftId: existingShift?.id ?? null,
    sourceEventId: event.id,
    exceptionType: "missing_punch_adjustment",
    reasonLabel: STAFF_RETRO_CORRECTION_REASON_LABEL,
    details: exceptionDetails,
    impactMinutes: 0,
    requestedByUserId: options.actorUserId,
  });

  const shift = await recomputeShiftForDate(employee.employeeId, workDate);
  const currentState = await recomputeCurrentState(employee.employeeId);

  console.info("[horodateur-staff-retro]", "correction_request_created", {
    employeeId: employee.employeeId,
    eventId: event.id,
    exceptionId: exception.id,
    actorRole: options.actorRole,
    eventType: options.eventType,
    workDate,
  });

  return { event, exception, shift, currentState };
}

function assertAdminCanReviewStaffRetroCorrection(options: {
  exception: HorodateurPhase1ExceptionRecord;
  sourceEvent: HorodateurPhase1EventRecord;
  approverRole: AppRole | null;
}) {
  const requiresAdmin =
    isStaffRetroCorrectionException({
      reason_label: options.exception.reason_label,
      details: options.exception.details,
    }) || isStaffRetroCorrectionEventNote(options.sourceEvent.notes ?? options.sourceEvent.note);

  if (requiresAdmin && options.approverRole !== "admin") {
    throw new HorodateurPhase1Error(
      "Seul un administrateur peut approuver ou refuser cette demande de correction rétroactive.",
      { code: "admin_approval_required", status: 403 }
    );
  }
}

export async function getWeeklyProjection(employeeId: number, weekStartDate?: string) {
  const employee = await resolveEmployeeById(employeeId);
  const resolvedWeekStartDate =
    weekStartDate ?? getWeekStartDate(new Date().toISOString());
  const effectiveShifts = await listShiftsForEmployeeWeek(employeeId, resolvedWeekStartDate);
  const workedMinutes = effectiveShifts.reduce(
    (sum, item) => sum + item.payable_minutes,
    0
  );
  const targetMinutes =
    Math.round(
      (employee.plannedWeeklyHours ?? HORODATEUR_PHASE1_WEEKLY_TARGET_HOURS) * 60
    ) || HORODATEUR_PHASE1_WEEKLY_TARGET_HOURS * 60;

  return {
    employeeId,
    weekStartDate: resolvedWeekStartDate,
    workedMinutes,
    targetMinutes,
    remainingMinutes: Math.max(0, targetMinutes - workedMinutes),
    projectedOverflowMinutes: Math.max(0, workedMinutes - targetMinutes),
    shiftCount: effectiveShifts.length,
    primaryCompanyLabel: getCompanyLabel(employee.primaryCompany),
  };
}

function sortEventsByOccurredAt(events: HorodateurPhase1EventRecord[]) {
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
    return String(left.id).localeCompare(String(right.id));
  });
}

function resolveAutomaticUnpaidLunchWindow(options: {
  employee: HorodateurPhase1EmployeeProfile;
  pendingEvents: HorodateurPhase1EventRecord[];
  approvedMealAlreadyApplied: boolean;
}): { start: string; end: string } | null {
  if (options.employee.lunchPaid || options.approvedMealAlreadyApplied) {
    return null;
  }

  const automaticMeals = options.pendingEvents.filter((event) => {
    if (!isAutomaticMissingPendingEvent(event)) {
      return false;
    }
    const canonical = toCanonicalEventType(event.event_type);
    return canonical === "meal_start" || canonical === "meal_end";
  });
  const mealStarts = automaticMeals
    .filter((event) => toCanonicalEventType(event.event_type) === "meal_start")
    .map((event) => getEventOccurredAt(event))
    .filter((value): value is string => Boolean(value))
    .sort();
  const mealStart = mealStarts[0];
  if (!mealStart) {
    return null;
  }

  const mealEnds = automaticMeals
    .filter((event) => toCanonicalEventType(event.event_type) === "meal_end")
    .map((event) => getEventOccurredAt(event))
    .filter((value): value is string => Boolean(value))
    .filter((value) => Date.parse(value) > Date.parse(mealStart))
    .sort();
  const mealEnd = mealEnds[mealEnds.length - 1];
  if (mealEnd) {
    return { start: mealStart, end: mealEnd };
  }

  const lunchMinutes = Math.max(0, options.employee.lunchMinutes || 0);
  if (lunchMinutes <= 0) {
    return null;
  }
  return {
    start: mealStart,
    end: new Date(Date.parse(mealStart) + lunchMinutes * 60_000).toISOString(),
  };
}

function splitOpenSegmentAroundUncertainLunch(
  segmentStart: string,
  segmentEnd: string,
  window: { start: string; end: string } | null
): { kept: number; excluded: number; insideWindow: boolean } {
  if (!window) {
    return {
      kept: diffMinutes(segmentStart, segmentEnd),
      excluded: 0,
      insideWindow: false,
    };
  }

  const startMs = Date.parse(segmentStart);
  const endMs = Date.parse(segmentEnd);
  const windowStartMs = Date.parse(window.start);
  const windowEndMs = Date.parse(window.end);
  if (
    ![startMs, endMs, windowStartMs, windowEndMs].every(Number.isFinite) ||
    windowEndMs <= windowStartMs
  ) {
    return {
      kept: diffMinutes(segmentStart, segmentEnd),
      excluded: 0,
      insideWindow: false,
    };
  }

  const overlapStart = Math.max(startMs, windowStartMs);
  const overlapEnd = Math.min(endMs, windowEndMs);
  if (overlapEnd <= overlapStart) {
    return {
      kept: diffMinutes(segmentStart, segmentEnd),
      excluded: 0,
      insideWindow: false,
    };
  }

  const keptLeft =
    overlapStart > startMs
      ? diffMinutes(segmentStart, new Date(overlapStart).toISOString())
      : 0;
  const keptRight =
    endMs > overlapEnd
      ? diffMinutes(new Date(overlapEnd).toISOString(), segmentEnd)
      : 0;
  return {
    kept: keptLeft + keptRight,
    excluded: diffMinutes(new Date(overlapStart).toISOString(), new Date(overlapEnd).toISOString()),
    insideWindow: endMs >= windowStartMs && endMs < windowEndMs,
  };
}

/** Fin/pause/repas en attente : le live ne doit pas depasser l'horodatage soumis. */
const PENDING_LIVE_ACCRUAL_CAP_EVENT_TYPES = new Set([
  "punch_out",
  "break_start",
  "meal_start",
]);

function getLatestPendingLiveAccrualCapAt(
  pendingOperationalEvents: HorodateurPhase1EventRecord[]
): string | null {
  let latestAt: string | null = null;
  let latestMs = -1;

  for (const event of pendingOperationalEvents) {
    if (
      isAutomaticMissingPendingPunchOut(event) ||
      isAutomaticMissingPendingEvent(event)
    ) {
      continue;
    }
    const canonical = toCanonicalEventType(event.event_type);
    if (!canonical || !PENDING_LIVE_ACCRUAL_CAP_EVENT_TYPES.has(canonical)) {
      continue;
    }
    const occurredAt = getEventOccurredAt(event);
    if (!occurredAt) {
      continue;
    }
    const ms = new Date(occurredAt).getTime();
    if (!Number.isFinite(ms) || ms < latestMs) {
      continue;
    }
    latestMs = ms;
    latestAt = occurredAt;
  }

  return latestAt;
}

/**
 * Calcule le temps affiché pour la journée sans persister en DB.
 * Reprend la logique de recomputeShiftForDate et ajoute le segment ouvert jusqu'à `now`.
 */
export function computeTodayLiveShiftDisplayMinutes(options: {
  employee: HorodateurPhase1EmployeeProfile;
  workDate: string;
  currentState: HorodateurPhase1CurrentStateRecord;
  todayShift: HorodateurPhase1ShiftRecord;
  approvedEventsToday: HorodateurPhase1EventRecord[];
  eventsToday: HorodateurPhase1EventRecord[];
  allApprovedEvents: HorodateurPhase1EventRecord[];
  now?: string;
}): HorodateurPhase1TodayTimeDisplay {
  const nowIso = options.now ?? new Date().toISOString();
  const resolvedState = resolveInitialCurrentState(options.currentState);
  const officialPayableMinutes = Math.max(0, options.todayShift.payable_minutes ?? 0);
  const approvedExceptionMinutes = Math.max(
    0,
    options.todayShift.approved_exception_minutes ?? 0
  );

  const orderedEvents = sortEventsByOccurredAt(options.approvedEventsToday);

  const hasApprovedShiftStartToday = orderedEvents.some((event) =>
    shouldTreatApprovedEventAsShiftStart(event, orderedEvents)
  );
  const pendingOperationalToday = options.eventsToday.filter((event) =>
    isOperationalPendingEvent(event)
  );
  const hasPendingOperationalPunchToday = pendingOperationalToday.length > 0;
  const hasPendingPunchInToday = pendingOperationalToday.some(
    (event) => toCanonicalEventType(event.event_type) === "punch_in"
  );
  const pendingLiveAccrualCapAt = getLatestPendingLiveAccrualCapAt(pendingOperationalToday);
  const blocksAccrualFromPendingPunchIn =
    hasPendingPunchInToday &&
    !hasApprovedShiftStartToday &&
    !isQuarterActiveState(resolvedState);
  const pendingPunchBlocksAccrual =
    blocksAccrualFromPendingPunchIn || Boolean(pendingLiveAccrualCapAt);

  const openShiftWorkDate = resolveActiveOpenShiftWorkDate(options.allApprovedEvents);
  const openShiftStartAt = resolveOpenShiftStartAt(options.allApprovedEvents);
  const openShiftSafetyCapAt = openShiftStartAt
    ? computeOpenShiftSafetyCapAt(openShiftStartAt)
    : null;
  const openShiftElapsedMinutes = openShiftStartAt
    ? computeOpenShiftElapsedMinutes(openShiftStartAt, nowIso)
    : 0;
  const historicalOpenShiftBeyondSafetyLimit = openShiftStartAt
    ? isOpenShiftBeyondSafetyLimit(openShiftStartAt, nowIso)
    : false;
  const openShiftSafetyCapReached = resolveOpenShiftSafetyCapForDisplay({
    currentState: resolvedState,
    historicalOpenShiftBeyondSafetyLimit,
  });
  const openShiftWorkDateMismatch =
    isQuarterActiveState(resolvedState) &&
    Boolean(openShiftWorkDate && openShiftWorkDate !== options.workDate);

  let shiftStartAt: string | null = null;
  let shiftEndAt: string | null = null;
  let workSegmentStartAt: string | null = null;
  let pauseStartAt: string | null = null;
  let dinnerStartAt: string | null = null;
  let unpaidBreakMinutes = 0;
  let unpaidLunchMinutes = 0;
  let approvedMealSeen = false;
  let workedMinutes = 0;
  let state: HorodateurPhase1StateKind = "hors_quart";

  for (const event of orderedEvents) {
    const eventOccurredAt = getEventOccurredAt(event);
    const canonicalEventType = toCanonicalEventType(event.event_type);

    if (!eventOccurredAt || !canonicalEventType) {
      continue;
    }

    if (shouldIgnorePaidOperationalEvent(options.employee, canonicalEventType)) {
      continue;
    }

    if (shouldTreatApprovedEventAsShiftStart(event, orderedEvents)) {
      if (shiftStartAt && shiftEndAt && state === "termine") {
        shiftEndAt = null;
        workSegmentStartAt = resolvePayableWorkSegmentStartAt({
          punchInOccurredAt: eventOccurredAt,
          workDate: options.workDate,
          scheduleStart: options.employee.scheduleStart,
        });
        state = "en_quart";
        continue;
      }

      if (!shiftStartAt) {
        shiftStartAt = eventOccurredAt;
        workSegmentStartAt = resolvePayableWorkSegmentStartAt({
          punchInOccurredAt: eventOccurredAt,
          workDate: options.workDate,
          scheduleStart: options.employee.scheduleStart,
        });
        state = "en_quart";
      }
      continue;
    }

    if (canonicalEventType === "break_start") {
      if (state === "en_quart" && workSegmentStartAt) {
        workedMinutes += diffMinutes(workSegmentStartAt, eventOccurredAt);
        workSegmentStartAt = null;
        pauseStartAt = eventOccurredAt;
        state = "en_pause";
      }
      continue;
    }

    if (canonicalEventType === "break_end") {
      if (state === "en_pause" && pauseStartAt) {
        const duration = diffMinutes(pauseStartAt, eventOccurredAt);
        if (!options.employee.pausePaid) {
          unpaidBreakMinutes += duration;
        }
        workSegmentStartAt = eventOccurredAt;
        pauseStartAt = null;
        state = "en_quart";
      }
      continue;
    }

    if (canonicalEventType === "meal_start") {
      if (state === "en_quart" && workSegmentStartAt) {
        workedMinutes += diffMinutes(workSegmentStartAt, eventOccurredAt);
        workSegmentStartAt = null;
        dinnerStartAt = eventOccurredAt;
        approvedMealSeen = true;
        state = "en_diner";
      }
      continue;
    }

    if (canonicalEventType === "meal_end") {
      if (state === "en_diner" && dinnerStartAt) {
        const duration = diffMinutes(dinnerStartAt, eventOccurredAt);
        if (!options.employee.lunchPaid) {
          unpaidLunchMinutes += duration;
        }
        workSegmentStartAt = eventOccurredAt;
        dinnerStartAt = null;
        state = "en_quart";
      }
      continue;
    }

    if (canonicalEventType === "punch_out") {
      if (!shiftStartAt) {
        state = "termine";
        continue;
      }
      shiftEndAt = eventOccurredAt;

      if (state === "en_quart" && workSegmentStartAt) {
        workedMinutes += diffMinutes(workSegmentStartAt, eventOccurredAt);
      } else if (state === "en_pause" && pauseStartAt) {
        const duration = diffMinutes(pauseStartAt, eventOccurredAt);
        if (!options.employee.pausePaid) {
          unpaidBreakMinutes += duration;
        }
      } else if (state === "en_diner" && dinnerStartAt) {
        const duration = diffMinutes(dinnerStartAt, eventOccurredAt);
        approvedMealSeen = true;
        if (!options.employee.lunchPaid) {
          unpaidLunchMinutes += duration;
        }
      }

      workSegmentStartAt = null;
      pauseStartAt = null;
      dinnerStartAt = null;
      state = "termine";
    }
  }

  const canAccrueOpenSegment =
    !blocksAccrualFromPendingPunchIn &&
    !openShiftWorkDateMismatch &&
    shiftStartAt &&
    !shiftEndAt &&
    state === "en_quart" &&
    workSegmentStartAt;

  let uncertainUnpaidLunchMinutes = 0;
  let accrualPausedForUncertainLunch = false;
  if (canAccrueOpenSegment && workSegmentStartAt) {
    const accrualEndIso = resolveLiveAccrualEndIso({
      nowIso,
      openShiftStartAt,
      pendingCapAt: pendingLiveAccrualCapAt,
    });
    if (new Date(accrualEndIso).getTime() > new Date(workSegmentStartAt).getTime()) {
      const split = splitOpenSegmentAroundUncertainLunch(
        workSegmentStartAt,
        accrualEndIso,
        resolveAutomaticUnpaidLunchWindow({
          employee: options.employee,
          pendingEvents: pendingOperationalToday,
          approvedMealAlreadyApplied: approvedMealSeen,
        })
      );
      workedMinutes += split.kept;
      uncertainUnpaidLunchMinutes = split.excluded;
      accrualPausedForUncertainLunch = split.insideWindow;
    }
  }

  const liveWorkedMinutes = workedMinutes;
  const livePayableMinutes = computeShiftPayableMinutes({
    workedMinutes: liveWorkedMinutes,
    unpaidBreakMinutes,
    unpaidLunchMinutes,
    approvedExceptionMinutes,
  });

  return {
    officialPayableMinutes,
    livePayableMinutes,
    liveWorkedMinutes,
    hasOpenShiftAccrual: Boolean(canAccrueOpenSegment) && !accrualPausedForUncertainLunch,
    hasPendingOperationalPunchToday,
    pendingPunchBlocksAccrual,
    openShiftWorkDateMismatch,
    openShiftWorkDate,
    openShiftSafetyCapReached,
    openShiftSafetyCapAt,
    openShiftElapsedMinutes,
    uncertainUnpaidLunchMinutes,
    computedAt: nowIso,
  };
}

function buildEmptyCurrentState(employee: HorodateurPhase1EmployeeProfile): HorodateurPhase1CurrentStateRecord {
  return {
    employee_id: employee.employeeId,
    current_state: "hors_quart",
    active_shift_id: null,
    active_shift_start_event_id: null,
    active_pause_start_event_id: null,
    active_dinner_start_event_id: null,
    last_event_id: null,
    last_event_type: null,
    last_event_at: null,
    company_context: employee.primaryCompany,
    has_open_exception: false,
  };
}

export async function getEmployeeDashboardSnapshotByAuthUserId(
  authUserId: string
): Promise<HorodateurPhase1EmployeeDashboardSnapshot> {
  const employee = await resolveEmployeeByAuthUserId(authUserId);
  const today = getLocalWorkDate(new Date().toISOString());
  const [
    weeklyProjection,
    pendingExceptions,
    eventsToday,
    allApprovedEvents,
  ] = await Promise.all([
    getWeeklyProjection(employee.employeeId),
    listPendingExceptions({ employeeId: employee.employeeId }),
    listEventsForEmployee({ employeeId: employee.employeeId, workDate: today }),
    listEventsForEmployee({
      employeeId: employee.employeeId,
      statuses: ["normal", "approuve"],
    }),
  ]);

  const recomputedState = await recomputeCurrentState(employee.employeeId, {
    persist: false,
  });
  const recomputedTodayShift = await recomputeShiftForDate(
    employee.employeeId,
    today,
    { persist: false }
  );

  const resolvedCurrentState = recomputedState ?? buildEmptyCurrentState(employee);
  const effectiveSchedule = await resolveEffectiveHorodateurScheduleForDate(
    employee,
    today
  );
  const latenessContext = buildEmployeeLatenessContext({
    employee,
    currentState: resolvedCurrentState,
    pendingExceptions,
    eventsToday,
    effectiveSchedule,
  });
  const resolvedTodayShift =
    recomputedTodayShift ??
    ({
      id: "",
      employee_id: employee.employeeId,
      work_date: today,
      week_start_date: getWeekStartDate(today),
      company_context: employee.primaryCompany,
      shift_start_at: null,
      shift_end_at: null,
      gross_minutes: 0,
      paid_break_minutes: 0,
      unpaid_break_minutes: 0,
      unpaid_lunch_minutes: 0,
      worked_minutes: 0,
      payable_minutes: 0,
      approved_exception_minutes: 0,
      pending_exception_minutes: 0,
      anomalies_count: 0,
      status: "ouvert",
      last_recomputed_at: new Date().toISOString(),
    } satisfies HorodateurPhase1ShiftRecord);
  const approvedEventsToday = eventsToday.filter(
    (event) => event.status === "normal" || event.status === "approuve"
  );
  const todayTimeDisplay = computeTodayLiveShiftDisplayMinutes({
    employee,
    workDate: today,
    currentState: resolvedCurrentState,
    todayShift: resolvedTodayShift,
    approvedEventsToday,
    eventsToday,
    allApprovedEvents,
  });

  return {
    employee,
    currentState: resolvedCurrentState,
    todayShift: resolvedTodayShift,
    todayTimeDisplay,
    weeklyProjection,
    pendingExceptions,
    pendingPunchOut: await buildPendingPunchOutSnapshot(employee.employeeId),
    latenessContext,
  };
}

export async function getEmployeeHistoryByAuthUserId(options: {
  authUserId: string;
  workDate?: string;
}) {
  const employee = await resolveEmployeeByAuthUserId(options.authUserId);
  const workDate = options.workDate ?? getLocalWorkDate(new Date().toISOString());
  const [events, exceptions, shift] = await Promise.all([
    listEventsForEmployee({ employeeId: employee.employeeId, workDate }),
    listExceptionsForShift({ employeeId: employee.employeeId, workDate }),
    getShiftByEmployeeAndWorkDate(employee.employeeId, workDate),
  ]);

  return {
    employee,
    workDate,
    shift,
    events: events.map((event) => ({
      id: event.id,
      employee_id: event.employee_id,
      event_type: event.event_type,
      occurredAt: getEventOccurredAt(event),
      source_module: null,
      company_context:
        shift?.company_context ??
        employee.primaryCompany ??
        null,
      actor_user_id: event.actor_user_id,
      actor_role: event.actor_role,
      source_kind: event.source_kind,
      status: event.status,
      requires_approval: event.requires_approval,
      exception_code: event.exception_code,
      approved_by: event.approved_by,
      approved_at: event.approved_at,
      rejected_by: event.rejected_by,
      rejected_at: event.rejected_at,
      approval_note: event.approval_note,
      related_event_id: event.related_event_id,
      work_date: event.work_date,
      week_start_date: event.week_start_date,
      is_manual_correction: event.is_manual_correction,
      notes: event.notes ?? event.note ?? null,
      metadata: {},
      livraison_id: null,
      dossier_id: null,
      sortie_id: null,
      created_at: event.created_at,
    })),
    exceptions: exceptions.map((item) => ({
      id: item.id,
      employee_id: item.employee_id,
      shift_id: item.shift_id,
      source_event_id: item.source_event_id,
      exception_type: item.exception_type,
      reason_label: item.reason_label,
      details: item.details,
      impact_minutes: item.impact_minutes,
      status: item.status,
      requested_at: item.requested_at,
      requested_by_user_id: item.requested_by_user_id,
      reviewed_at: item.reviewed_at,
      reviewed_by_user_id: item.reviewed_by_user_id,
      review_note: item.review_note,
      approved_minutes: item.approved_minutes,
      created_at: item.created_at,
      updated_at: item.updated_at,
    })),
  };
}

export async function listDirectionLiveBoard(options?: {
  organizationId?: string;
}): Promise<HorodateurPhase1DirectionLiveRow[]> {
  const employees = await listActiveEmployees({
    organizationId: options?.organizationId,
  });
  const today = getLocalWorkDate(new Date().toISOString());

  const rows = await Promise.all(
    employees.map(async (employee) => {
      const [weeklyProjection, eventsToday, allApprovedEvents] = await Promise.all([
        getWeeklyProjection(employee.employeeId),
        listEventsForEmployee({ employeeId: employee.employeeId, workDate: today }),
        listEventsForEmployee({
          employeeId: employee.employeeId,
          statuses: ["normal", "approuve"],
        }),
      ]);
      const recomputedState = await recomputeCurrentState(employee.employeeId, {
        persist: false,
      });
      const recomputedTodayShift = await recomputeShiftForDate(
        employee.employeeId,
        today,
        { persist: false }
      );
      const resolvedCurrentState = recomputedState ?? buildEmptyCurrentState(employee);
      const resolvedTodayShift =
        recomputedTodayShift ??
        ({
          id: "",
          employee_id: employee.employeeId,
          work_date: today,
          week_start_date: getWeekStartDate(today),
          company_context: employee.primaryCompany,
          shift_start_at: null,
          shift_end_at: null,
          gross_minutes: 0,
          paid_break_minutes: 0,
          unpaid_break_minutes: 0,
          unpaid_lunch_minutes: 0,
          worked_minutes: 0,
          payable_minutes: 0,
          approved_exception_minutes: 0,
          pending_exception_minutes: 0,
          anomalies_count: 0,
          status: "ouvert",
          last_recomputed_at: new Date().toISOString(),
        } satisfies HorodateurPhase1ShiftRecord);
      const approvedEventsToday = eventsToday.filter(
        (event) => event.status === "normal" || event.status === "approuve"
      );
      const todayTimeDisplay = computeTodayLiveShiftDisplayMinutes({
        employee,
        workDate: today,
        currentState: resolvedCurrentState,
        todayShift: resolvedTodayShift,
        approvedEventsToday,
        eventsToday,
        allApprovedEvents,
      });

      const determiningEvent = selectDeterminingDisplayEvent(eventsToday, {
        shiftClosed:
          resolvedCurrentState.current_state === "termine" ||
          Boolean(resolvedTodayShift.shift_end_at),
      });
      return {
        employeeId: employee.employeeId,
        fullName: employee.fullName,
        email: employee.email,
        primaryCompany: employee.primaryCompany,
        currentState: resolvedCurrentState.current_state ?? "hors_quart",
        lastEventAt: determiningEvent
          ? getEventOccurredAt(determiningEvent)
          : resolvedCurrentState.last_event_at ?? null,
        lastEventType: determiningEvent
          ? determiningEvent.event_type
          : resolvedCurrentState.last_event_type ?? null,
        todayShift: resolvedTodayShift,
        todayTimeDisplay,
        workedMinutes: todayTimeDisplay.liveWorkedMinutes,
        payableMinutesToday: todayTimeDisplay.livePayableMinutes,
        pauseMinutes: Math.max(
          0,
          (resolvedTodayShift.unpaid_break_minutes ?? 0) +
            (resolvedTodayShift.unpaid_lunch_minutes ?? 0) +
            (resolvedTodayShift.paid_break_minutes ?? 0)
        ),
        weekWorkedMinutes: weeklyProjection.workedMinutes,
        weekTargetMinutes: weeklyProjection.targetMinutes,
        weekRemainingMinutes: weeklyProjection.remainingMinutes,
        weeklyProgressMinutes: weeklyProjection.workedMinutes,
        weeklyTargetMinutes: weeklyProjection.targetMinutes,
        projectedOverflowMinutes: weeklyProjection.projectedOverflowMinutes,
        hasOpenException: resolvedCurrentState.has_open_exception ?? false,
        shiftStartAt:
          resolvedTodayShift.shift_start_at ??
          getEventOccurredAt(
            sortHorodateurEventsByOccurredAt(
              eventsToday.filter((event) => isCalendarDayPunchIn(event, today))
            )[0]
          ) ??
          resolvedCurrentState.last_event_at ??
          null,
      };
    })
  );

  return rows;
}

export async function listPendingExceptionsForDirection(options: {
  organizationId: string;
}) {
  const organizationId = options.organizationId?.trim() ?? "";
  if (!organizationId) {
    throw new HorodateurPhase1Error("Organisation obligatoire.", {
      code: "organization_required",
      status: 400,
    });
  }
  const exceptions = await listPendingExceptions({
    organizationId,
  });
  const events = await Promise.all(
    exceptions.map((item) => getEventById(item.source_event_id))
  );
  const employeeIds = Array.from(new Set(exceptions.map((item) => item.employee_id)));
  const employees = await Promise.all(employeeIds.map((employeeId) => resolveEmployeeById(employeeId)));
  const employeeMap = new Map(employees.map((item) => [item.employeeId, item]));
  const eventMap = new Map(
    events.filter((item): item is HorodateurPhase1EventRecord => Boolean(item)).map((item) => [item.id, item])
  );

  return exceptions.map((item) => ({
    ...item,
    event:
      eventMap.get(item.source_event_id) != null
        ? {
            id: eventMap.get(item.source_event_id)!.id,
            employee_id: eventMap.get(item.source_event_id)!.employee_id,
            event_type: eventMap.get(item.source_event_id)!.event_type,
            occurredAt: getEventOccurredAt(eventMap.get(item.source_event_id)!),
            work_date: eventMap.get(item.source_event_id)!.work_date ?? null,
            status: eventMap.get(item.source_event_id)!.status,
            notes:
              eventMap.get(item.source_event_id)!.notes ??
              eventMap.get(item.source_event_id)!.note ??
              null,
          }
        : null,
    employee: employeeMap.get(item.employee_id) ?? null,
  })).sort((left, right) => {
    const priority = compareHorodateurExceptionReviewPriority(
      {
        exception_type: left.exception_type,
        event_type: left.event?.event_type ?? null,
      },
      {
        exception_type: right.exception_type,
        event_type: right.event?.event_type ?? null,
      }
    );
    if (priority !== 0) {
      return priority;
    }
    return (
      new Date(right.requested_at).getTime() - new Date(left.requested_at).getTime()
    );
  });
}

export async function getDirectionDashboardHorodateurAlerts(organizationId: string): Promise<{
  pendingCount: number;
  items: HorodateurPhase1DirectionPendingExceptionAlert[];
}> {
  const exceptions = await listPendingExceptionsForDirection({ organizationId });

  const items = exceptions
    .slice()
    .sort((left, right) => {
      const leftTime = new Date(left.requested_at).getTime();
      const rightTime = new Date(right.requested_at).getTime();
      return rightTime - leftTime;
    })
    .slice(0, 3)
    .map((item) => ({
      id: item.id,
      employeeId: item.employee_id,
      employeeName: item.employee?.fullName ?? null,
      employeeEmail: item.employee?.email ?? null,
      exceptionType: item.exception_type,
      reasonLabel: item.reason_label,
      occurredAt: item.event?.occurredAt ?? null,
      requestedAt: item.requested_at,
    }));

  return {
    pendingCount: exceptions.length,
    items,
  };
}

export async function approveHorodateurException(options: {
  actorUserId: string;
  organizationId: string;
  approverRole?: AppRole | null;
  exceptionId: string;
  reviewNote?: string | null;
  approvedMinutes?: number | null;
  correctedOccurredAt?: string | null;
  correctedRelatedOccurredAt?: string | null;
}) {
  const exception = await getExceptionByIdForOrganization(
    options.exceptionId,
    options.organizationId
  );

  if (!exception) {
    throw new HorodateurPhase1Error("Exception introuvable.", {
      code: "exception_not_found",
      status: 404,
    });
  }

  if (exception.status !== "en_attente") {
    throw new HorodateurPhase1Error("Cette exception a deja ete traitee.", {
      code: "exception_already_reviewed",
      status: 409,
    });
  }

  const reviewedException = await updateExceptionReview({
    exceptionId: exception.id,
    status:
      typeof options.approvedMinutes === "number" &&
      options.approvedMinutes >= 0 &&
      options.approvedMinutes !== exception.impact_minutes
        ? "modifie"
        : "approuve",
    reviewedByUserId: options.actorUserId,
    reviewNote: options.reviewNote ?? null,
    approvedMinutes: options.approvedMinutes ?? null,
  });

  let sourceEvent = await getEventById(exception.source_event_id);
  if (!sourceEvent) {
    throw new HorodateurPhase1Error("Evenement source introuvable.", {
      code: "source_event_not_found",
      status: 404,
    });
  }

  assertAdminCanReviewStaffRetroCorrection({
    exception,
    sourceEvent,
    approverRole: options.approverRole ?? null,
  });

  if (options.correctedOccurredAt) {
    sourceEvent = await updateEventOccurredAt({
      eventId: sourceEvent.id,
      occurredAt: options.correctedOccurredAt,
      updatedByUserId: options.actorUserId,
    });
  }

  if (options.correctedRelatedOccurredAt && sourceEvent.related_event_id) {
    await updateEventOccurredAt({
      eventId: sourceEvent.related_event_id,
      occurredAt: options.correctedRelatedOccurredAt,
      updatedByUserId: options.actorUserId,
    });
  }

  const event = await updateEventReviewStatus({
    eventId: sourceEvent.id,
    status: "approuve",
    reviewedByUserId: options.actorUserId,
    reviewNote: options.reviewNote ?? null,
  });

  const shift = await recomputeShiftForDate(
    exception.employee_id,
    event.work_date ??
      getLocalWorkDate(getEventOccurredAt(event) ?? new Date().toISOString())
  );
  const currentState = await recomputeCurrentState(exception.employee_id);
  console.info("[horodateur-exception]", "exception_approved_with_adjusted_time", {
    employeeId: exception.employee_id,
    exceptionId: exception.id,
    sourceEventId: sourceEvent.id,
    sourceTimeAdjusted: Boolean(options.correctedOccurredAt),
    relatedTimeAdjusted: Boolean(options.correctedRelatedOccurredAt && sourceEvent.related_event_id),
  });

  let employeeNotify: Awaited<
    ReturnType<typeof notifyEmployeeHorodateurExceptionDecision>
  > | null = null;
  try {
    const employee = await getEmployeeById(exception.employee_id);
    if (employee) {
      employeeNotify = await notifyEmployeeHorodateurExceptionDecision({
        employee,
        outcome: reviewedException.status === "modifie" ? "adjusted" : "approved",
        exceptionId: exception.id,
      });
    }
  } catch (error) {
    console.error("[horodateur-exception-employee-notify]", {
      exceptionId: exception.id,
      employeeId: exception.employee_id,
      message: error instanceof Error ? error.message : String(error),
    });
  }

  const admin = tryCreateAdminClient();
  if (admin) {
    await markHorodateurExceptionAppAlertHandled(
      admin,
      exception.id,
      options.actorUserId,
      "approved"
    );
  }

  return {
    exception: reviewedException,
    event,
    shift,
    currentState,
    employeeNotify,
  };
}

export async function refuseHorodateurException(options: {
  actorUserId: string;
  organizationId: string;
  approverRole?: AppRole | null;
  exceptionId: string;
  reviewNote: string;
}) {
  const normalizedReviewNote = String(options.reviewNote ?? "").trim();

  if (!normalizedReviewNote) {
    throw new HorodateurPhase1Error("Une note est obligatoire pour refuser une exception.", {
      code: "review_note_required",
      status: 400,
    });
  }

  const exception = await getExceptionByIdForOrganization(
    options.exceptionId,
    options.organizationId
  );

  if (!exception) {
    throw new HorodateurPhase1Error("Exception introuvable.", {
      code: "exception_not_found",
      status: 404,
    });
  }

  if (exception.status !== "en_attente") {
    throw new HorodateurPhase1Error("Cette exception a deja ete traitee.", {
      code: "exception_already_reviewed",
      status: 409,
    });
  }

  const sourceEventForReview = await getEventById(exception.source_event_id);
  if (!sourceEventForReview) {
    throw new HorodateurPhase1Error("Evenement source introuvable.", {
      code: "source_event_not_found",
      status: 404,
    });
  }

  assertAdminCanReviewStaffRetroCorrection({
    exception,
    sourceEvent: sourceEventForReview,
    approverRole: options.approverRole ?? null,
  });

  const reviewedException = await updateExceptionReview({
    exceptionId: exception.id,
    status: "refuse",
    reviewedByUserId: options.actorUserId,
    reviewNote: normalizedReviewNote,
    approvedMinutes: null,
  });

  const event = await updateEventReviewStatus({
    eventId: exception.source_event_id,
    status: "refuse",
    reviewedByUserId: options.actorUserId,
    reviewNote: normalizedReviewNote,
  });

  const shift = await recomputeShiftForDate(
    exception.employee_id,
    event.work_date ??
      getLocalWorkDate(getEventOccurredAt(event) ?? new Date().toISOString())
  );
  const currentState = await recomputeCurrentState(exception.employee_id);
  console.info("[horodateur-exception]", "exception_refused_pending_removed", {
    employeeId: exception.employee_id,
    exceptionId: exception.id,
    eventId: exception.source_event_id,
    currentState: currentState.current_state,
  });

  let employeeNotify: Awaited<
    ReturnType<typeof notifyEmployeeHorodateurExceptionDecision>
  > | null = null;
  try {
    const employee = await getEmployeeById(exception.employee_id);
    if (employee) {
      employeeNotify = await notifyEmployeeHorodateurExceptionDecision({
        employee,
        outcome: "rejected",
        exceptionId: exception.id,
      });
    }
  } catch (error) {
    console.error("[horodateur-exception-employee-notify]", {
      exceptionId: exception.id,
      employeeId: exception.employee_id,
      message: error instanceof Error ? error.message : String(error),
    });
  }

  const adminRefuse = tryCreateAdminClient();
  if (adminRefuse) {
    await markHorodateurExceptionAppAlertHandled(
      adminRefuse,
      exception.id,
      options.actorUserId,
      "rejected"
    );
  }

  return {
    exception: reviewedException,
    event,
    shift,
    currentState,
    employeeNotify,
  };
}
