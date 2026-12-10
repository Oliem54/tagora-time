/**
 * Règles pures du centre Notifications & SMS.
 * Aucun envoi, aucune écriture, aucun secret.
 */

export const HORORA_SMS_CATCHUP_MAX_MINUTES = 10;
export const HORORA_DEFAULT_REMINDER_MINUTES = 5;
export const HORORA_DEFAULT_EMPLOYEE_SMS_DAILY_LIMIT = 6;
export const HORORA_DEFAULT_DIRECTION_SMS_DAILY_LIMIT = 4;
export const HORORA_DEFAULT_TOKEN_TTL_MINUTES = 12 * 60;

export const NOTIFICATION_ALERT_CATEGORIES = [
  "preventive_shift_end",
  "missing_entry",
  "missing_exit",
  "missing_break_start",
  "missing_break_end",
  "missing_meal_start",
  "missing_meal_end",
  "still_working",
  "correction_requested",
  "correction_decided",
  "critical_persistent",
] as const;

export type NotificationAlertCategory =
  (typeof NOTIFICATION_ALERT_CATEGORIES)[number];

export const NOTIFICATION_CHANNELS = [
  "sms_immediate",
  "horora",
  "digest",
  "none",
] as const;

export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export type NotificationSeverity = "info" | "important" | "critical";

export type NotificationEmployeeRef = {
  employeeId: number;
  fullName: string;
  organizationId: string;
  team: string | null;
  department: string | null;
  active: boolean;
  hasFixedEnd: boolean;
};

export type CategoryRule = {
  enabled: boolean;
  employeeChannel: NotificationChannel;
  directionChannel: NotificationChannel;
  delayMinutes: number;
  severity: NotificationSeverity;
  grouping: "single" | "digest";
  /** Une anomalie reste inscrite même si le SMS est coupé. */
  recordAnomaly: boolean;
  /** Une exception individuelle ne peut pas éteindre cet enregistrement. */
  complianceLock: boolean;
  punchRequired: boolean;
};

export type CoverageRule = {
  mode: "all_active" | "selected" | "department" | "team";
  employeeIds: number[];
  departments: string[];
  teams: string[];
  excludedEmployeeIds: number[];
};

export type IndividualOverride = {
  employeeId: number;
  categories: Partial<
    Record<
      NotificationAlertCategory,
      { enabled?: boolean; employeeChannel?: NotificationChannel }
    >
  >;
};

export type TeamCategoryRule = {
  team: string;
  categories: Partial<
    Record<
      NotificationAlertCategory,
      { enabled?: boolean; employeeChannel?: NotificationChannel; directionChannel?: NotificationChannel }
    >
  >;
};

export type NotificationRecipient = {
  id: string;
  name: string;
  organizationId: string;
  employeeId: number | null;
  categories: NotificationAlertCategory[];
  channel: NotificationChannel;
  employeeIds: number[];
  teams: string[];
  departments: string[];
  backupRecipientId: string | null;
  /** Recevoir un SMS n'accorde aucun droit d'approbation. */
  canApprove: false;
};

export type SmsTemplateSet = {
  fr: Record<string, string>;
  en: Record<string, string>;
};

export type QuietHours = {
  enabled: boolean;
  /** Minute du jour, 0 à 1439, fuseau de l'entreprise. */
  startMinutes: number;
  endMinutes: number;
};

export type NotificationCenterConfig = {
  version: 1;
  organizationId: string;
  reminderDelayMinutes: number;
  catchupMaxMinutes: number;
  tokenTtlMinutes: number;
  employeeDailySmsLimit: number;
  directionDailySmsLimit: number;
  quietHours: QuietHours;
  categories: Record<NotificationAlertCategory, CategoryRule>;
  coverage: CoverageRule;
  teamRules: TeamCategoryRule[];
  overrides: IndividualOverride[];
  recipients: NotificationRecipient[];
  templates: SmsTemplateSet;
};

export type SmsDeliveryClass =
  | "not_generated"
  | "skipped"
  | "queued"
  | "accepted"
  | "sent"
  | "delivered"
  | "failed";

const CATEGORY_LABELS: Record<NotificationAlertCategory, string> = {
  preventive_shift_end: "Rappel avant la fin du quart",
  missing_entry: "Entrée manquante",
  missing_exit: "Sortie manquante",
  missing_break_start: "Début de pause manquant",
  missing_break_end: "Fin de pause manquante",
  missing_meal_start: "Début de dîner manquant",
  missing_meal_end: "Fin de dîner manquante",
  still_working: "Employé travaille encore",
  correction_requested: "Correction demandée",
  correction_decided: "Correction approuvée ou refusée",
  critical_persistent: "Anomalie critique persistante",
};

export function notificationCategoryLabel(category: NotificationAlertCategory): string {
  return CATEGORY_LABELS[category];
}

export function categoryForPunchEvent(
  eventType: string,
  kind: "preventive" | "missing"
): NotificationAlertCategory | null {
  if (kind === "preventive") {
    return eventType === "quart_fin" ? "preventive_shift_end" : null;
  }
  switch (eventType) {
    case "quart_debut":
      return "missing_entry";
    case "quart_fin":
      return "missing_exit";
    case "pause_debut":
      return "missing_break_start";
    case "pause_fin":
      return "missing_break_end";
    case "dinner_debut":
      return "missing_meal_start";
    case "dinner_fin":
      return "missing_meal_end";
    default:
      return null;
  }
}

function rule(
  partial: Pick<CategoryRule, "enabled" | "employeeChannel" | "directionChannel" | "delayMinutes" | "severity" | "grouping" | "punchRequired"> &
    Partial<Pick<CategoryRule, "recordAnomaly" | "complianceLock">>
): CategoryRule {
  return {
    ...partial,
    recordAnomaly: partial.recordAnomaly ?? partial.severity !== "info",
    complianceLock: partial.complianceLock ?? false,
  };
}

export function defaultCategoryRules(
  reminderMinutes = HORORA_DEFAULT_REMINDER_MINUTES
): Record<NotificationAlertCategory, CategoryRule> {
  const reminder = Math.max(5, Math.floor(reminderMinutes));
  return {
    preventive_shift_end: rule({
      enabled: true,
      employeeChannel: "sms_immediate",
      directionChannel: "none",
      delayMinutes: -reminder,
      severity: "info",
      grouping: "single",
      punchRequired: true,
      recordAnomaly: false,
    }),
    missing_entry: rule({
      enabled: true,
      employeeChannel: "sms_immediate",
      directionChannel: "horora",
      delayMinutes: reminder,
      severity: "important",
      grouping: "single",
      punchRequired: true,
      recordAnomaly: true,
      complianceLock: true,
    }),
    missing_exit: rule({
      enabled: true,
      employeeChannel: "sms_immediate",
      directionChannel: "horora",
      delayMinutes: reminder,
      severity: "important",
      grouping: "single",
      punchRequired: true,
      recordAnomaly: true,
      complianceLock: true,
    }),
    missing_break_start: rule({
      enabled: false,
      employeeChannel: "none",
      directionChannel: "horora",
      delayMinutes: reminder,
      severity: "info",
      grouping: "digest",
      punchRequired: true,
    }),
    missing_break_end: rule({
      enabled: false,
      employeeChannel: "none",
      directionChannel: "horora",
      delayMinutes: reminder,
      severity: "info",
      grouping: "digest",
      punchRequired: true,
    }),
    missing_meal_start: rule({
      enabled: false,
      employeeChannel: "sms_immediate",
      directionChannel: "horora",
      delayMinutes: reminder,
      severity: "info",
      grouping: "digest",
      punchRequired: true,
    }),
    missing_meal_end: rule({
      enabled: false,
      employeeChannel: "sms_immediate",
      directionChannel: "horora",
      delayMinutes: reminder,
      severity: "info",
      grouping: "digest",
      punchRequired: true,
    }),
    still_working: rule({
      enabled: true,
      employeeChannel: "horora",
      directionChannel: "horora",
      delayMinutes: reminder,
      severity: "info",
      grouping: "single",
      punchRequired: false,
      recordAnomaly: false,
    }),
    correction_requested: rule({
      enabled: true,
      employeeChannel: "horora",
      directionChannel: "horora",
      delayMinutes: 0,
      severity: "important",
      grouping: "single",
      punchRequired: false,
      recordAnomaly: true,
    }),
    correction_decided: rule({
      enabled: true,
      employeeChannel: "horora",
      directionChannel: "none",
      delayMinutes: 0,
      severity: "info",
      grouping: "single",
      punchRequired: false,
      recordAnomaly: true,
    }),
    critical_persistent: rule({
      enabled: true,
      employeeChannel: "horora",
      directionChannel: "sms_immediate",
      delayMinutes: reminder + 10,
      severity: "critical",
      grouping: "single",
      punchRequired: false,
      recordAnomaly: true,
      complianceLock: true,
    }),
  };
}

export function defaultSmsTemplates(): SmsTemplateSet {
  return {
    fr: {
      preventive_shift_end:
        "HORORA : ton quart se termine dans 5 minutes. N'oublie pas ton pointage. {{lien}}",
      missing_exit:
        "HORORA : ta sortie prévue à {{heure}} n'est pas confirmée. Tu peux répondre ici : {{lien}}",
      missing_entry:
        "HORORA : ton entrée prévue à {{heure}} n'est pas confirmée. {{lien}}",
      missing_meal_end:
        "HORORA : ton retour de dîner prévu à {{heure}} n'est pas confirmé. {{lien}}",
      missing_meal_start:
        "HORORA : ton dîner prévu à {{heure}} n'est pas confirmé. {{lien}}",
      direction_missing_exit:
        "HORORA : {{nom}} n'a pas confirmé sa sortie de {{heure}}. Répondre : {{lien}}",
      direction_missing_entry:
        "HORORA : {{nom}} n'a pas confirmé son entrée de {{heure}}. Répondre : {{lien}}",
      missing_break_start:
        "HORORA : ta pause prévue à {{heure}} n'est pas confirmée. {{lien}}",
      missing_break_end:
        "HORORA : ton retour de pause prévu à {{heure}} n'est pas confirmé. {{lien}}",
      direction_missing_break_start:
        "HORORA : {{nom}} n'a pas confirmé sa pause de {{heure}}. Répondre : {{lien}}",
      direction_missing_break_end:
        "HORORA : {{nom}} n'a pas confirmé son retour de pause de {{heure}}. Répondre : {{lien}}",
      direction_missing_meal_start:
        "HORORA : {{nom}} n'a pas confirmé son dîner de {{heure}}. Répondre : {{lien}}",
      direction_missing_meal_end:
        "HORORA : {{nom}} n'a pas confirmé son retour de dîner de {{heure}}. Répondre : {{lien}}",
    },
    en: {
      preventive_shift_end:
        "HORORA: your shift ends in 5 minutes. Remember to punch. {{lien}}",
      missing_exit:
        "HORORA: your scheduled exit at {{heure}} is not confirmed. Reply here: {{lien}}",
      missing_entry:
        "HORORA: your scheduled start at {{heure}} is not confirmed. {{lien}}",
      missing_meal_end:
        "HORORA: your scheduled return from meal at {{heure}} is not confirmed. {{lien}}",
      direction_missing_exit:
        "HORORA: {{nom}} has not confirmed the {{heure}} exit. Reply: {{lien}}",
    },
  };
}

export function defaultNotificationCenterConfig(
  organizationId: string,
  reminderMinutes = HORORA_DEFAULT_REMINDER_MINUTES
): NotificationCenterConfig {
  return {
    version: 1,
    organizationId,
    reminderDelayMinutes: Math.max(5, Math.floor(reminderMinutes)),
    catchupMaxMinutes: HORORA_SMS_CATCHUP_MAX_MINUTES,
    tokenTtlMinutes: HORORA_DEFAULT_TOKEN_TTL_MINUTES,
    employeeDailySmsLimit: HORORA_DEFAULT_EMPLOYEE_SMS_DAILY_LIMIT,
    directionDailySmsLimit: HORORA_DEFAULT_DIRECTION_SMS_DAILY_LIMIT,
    quietHours: { enabled: false, startMinutes: 22 * 60, endMinutes: 6 * 60 },
    categories: defaultCategoryRules(reminderMinutes),
    coverage: {
      mode: "all_active",
      employeeIds: [],
      departments: [],
      teams: [],
      excludedEmployeeIds: [],
    },
    teamRules: [],
    overrides: [],
    recipients: [],
    templates: defaultSmsTemplates(),
  };
}

export function minutesAfterScheduled(currentMinutes: number, scheduledMinutes: number): number {
  let delta = currentMinutes - scheduledMinutes;
  if (delta < -12 * 60) delta += 24 * 60;
  if (delta > 12 * 60) delta -= 24 * 60;
  return delta;
}

export function isQuietHour(
  nowMinutes: number | null | undefined,
  quiet: QuietHours | undefined
): boolean {
  if (!quiet?.enabled || nowMinutes == null || !Number.isFinite(nowMinutes)) return false;
  const start = quiet.startMinutes;
  const end = quiet.endMinutes;
  if (start === end) return false;
  const minute = ((Math.floor(nowMinutes) % 1440) + 1440) % 1440;
  if (start < end) return minute >= start && minute < end;
  return minute >= start || minute < end;
}

export function incidentScheduleKey(eventType: string, scheduledLabel: string): string {
  return `${eventType}|${scheduledLabel}`;
}

export function validateDeclaredClockTime(
  value: string | null | undefined
): { ok: true; time: string } | { ok: false; message: string } {
  const text = value?.trim() ?? "";
  const match = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!match) {
    return { ok: false, message: "Indiquez une heure valide, par exemple 16:30." };
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) {
    return { ok: false, message: "Indiquez une heure valide, par exemple 16:30." };
  }
  return { ok: true, time: `${String(hour).padStart(2, "0")}:${match[2]}` };
}

export function classifySmsLinkState(options: {
  usedAt: string | null;
  expiresAt: string;
  now: number;
}): "used" | "expired" | "ready" {
  if (options.usedAt) return "used";
  const expires = new Date(options.expiresAt).getTime();
  if (!Number.isFinite(expires) || expires < options.now) return "expired";
  return "ready";
}

export function directionActorMayAnswer(options: {
  actorEmployeeId: number | null;
  recipientEmployeeId: number | null;
}): boolean {
  return (
    options.actorEmployeeId != null &&
    options.recipientEmployeeId != null &&
    options.actorEmployeeId === options.recipientEmployeeId
  );
}

export function isInsideSmsWindow(options: {
  elapsedMinutes: number;
  delayMinutes: number;
  catchupMaxMinutes: number;
}): boolean {
  if (options.delayMinutes < 0) {
    return (
      options.elapsedMinutes >= options.delayMinutes && options.elapsedMinutes < 0
    );
  }
  const latest = options.delayMinutes + Math.max(0, options.catchupMaxMinutes);
  return options.elapsedMinutes >= options.delayMinutes && options.elapsedMinutes <= latest;
}

export function employeeCovered(
  config: NotificationCenterConfig,
  employee: NotificationEmployeeRef
): boolean {
  if (employee.organizationId !== config.organizationId || !employee.active) return false;
  if (config.coverage.excludedEmployeeIds.includes(employee.employeeId)) return false;
  if (config.coverage.mode === "all_active") return true;
  if (config.coverage.mode === "selected") {
    return config.coverage.employeeIds.includes(employee.employeeId);
  }
  if (config.coverage.mode === "department") {
    return Boolean(
      employee.department && config.coverage.departments.includes(employee.department)
    );
  }
  return Boolean(employee.team && config.coverage.teams.includes(employee.team));
}

export type EffectiveAlert = CategoryRule & {
  source: "compliance" | "individual" | "team" | "organization";
  employeeSms: boolean;
  directionSms: boolean;
};

export function resolveEffectiveAlert(options: {
  config: NotificationCenterConfig;
  employee: NotificationEmployeeRef;
  category: NotificationAlertCategory;
}): EffectiveAlert {
  const base = options.config.categories[options.category];
  const team = options.employee.team
    ? options.config.teamRules.find((item) => item.team === options.employee.team)?.categories[
        options.category
      ]
    : undefined;
  const individual = options.config.overrides
    .find((item) => item.employeeId === options.employee.employeeId)
    ?.categories[options.category];

  let enabled = base.enabled;
  let employeeChannel = base.employeeChannel;
  let directionChannel = base.directionChannel;
  let source: EffectiveAlert["source"] = "organization";

  if (team) {
    if (typeof team.enabled === "boolean") enabled = team.enabled;
    if (team.employeeChannel) employeeChannel = team.employeeChannel;
    if (team.directionChannel) directionChannel = team.directionChannel;
    source = "team";
  }

  if (individual) {
    if (typeof individual.enabled === "boolean" && !base.complianceLock) {
      enabled = individual.enabled;
    }
    if (individual.employeeChannel && !base.complianceLock) {
      employeeChannel = individual.employeeChannel;
    } else if (individual.employeeChannel && base.complianceLock) {
      employeeChannel = individual.employeeChannel;
    }
    source = "individual";
  }

  if (base.complianceLock) {
    source = individual || team ? source : "compliance";
    if (individual && individual.enabled === false) source = "compliance";
  }

  if (
    options.category === "preventive_shift_end" &&
    !options.employee.hasFixedEnd
  ) {
    enabled = false;
    source = "organization";
  }

  const covered = employeeCovered(options.config, options.employee);
  const employeeSms =
    covered && enabled && employeeChannel === "sms_immediate";
  const directionSms =
    covered && enabled && directionChannel === "sms_immediate";

  return {
    ...base,
    enabled: covered ? enabled : false,
    employeeChannel,
    directionChannel,
    recordAnomaly: base.complianceLock ? true : base.recordAnomaly && covered,
    source: covered ? source : "organization",
    employeeSms,
    directionSms,
  };
}

export type RecipientPreviewPerson = {
  name: string;
  channel: NotificationChannel;
  role: "employee" | "direction" | "backup";
};

export type RecipientPreview = {
  people: RecipientPreviewPerson[];
  directionSms: boolean;
  hororaVisible: boolean;
  noDirectionRecipient: boolean;
  summary: string;
};

export function effectiveRecipientChannel(
  categoryChannel: NotificationChannel,
  recipientChannel: NotificationChannel
): NotificationChannel {
  if (categoryChannel === "none") return "none";
  if (categoryChannel === "sms_immediate") return recipientChannel;
  return categoryChannel;
}

export function matchingNotificationRecipients(options: {
  config: NotificationCenterConfig;
  employee: NotificationEmployeeRef;
  category: NotificationAlertCategory;
}): NotificationRecipient[] {
  return options.config.recipients.filter((recipient) => {
    if (recipient.organizationId !== options.config.organizationId) return false;
    if (!recipient.categories.includes(options.category)) return false;
    if (
      recipient.employeeIds.length > 0 &&
      !recipient.employeeIds.includes(options.employee.employeeId)
    ) {
      return false;
    }
    if (recipient.teams.length > 0 && !recipient.teams.includes(options.employee.team ?? "")) {
      return false;
    }
    if (
      recipient.departments.length > 0 &&
      !recipient.departments.includes(options.employee.department ?? "")
    ) {
      return false;
    }
    return true;
  });
}

export function directionSmsRecipients(options: {
  config: NotificationCenterConfig;
  employee: NotificationEmployeeRef;
  category: NotificationAlertCategory;
}): NotificationRecipient[] {
  const effective = resolveEffectiveAlert(options);
  if (!effective.directionSms) return [];
  const selected: NotificationRecipient[] = [];
  const seen = new Set<string>();
  for (const recipient of matchingNotificationRecipients(options)) {
    const channel = effectiveRecipientChannel(effective.directionChannel, recipient.channel);
    if (channel !== "sms_immediate") continue;
    if (!seen.has(recipient.id)) {
      selected.push(recipient);
      seen.add(recipient.id);
    }
    if (!recipient.backupRecipientId) continue;
    const backup = options.config.recipients.find(
      (item) =>
        item.id === recipient.backupRecipientId &&
        item.organizationId === options.config.organizationId
    );
    if (!backup || seen.has(backup.id)) continue;
    const backupChannel = effectiveRecipientChannel(effective.directionChannel, backup.channel);
    if (backupChannel !== "sms_immediate") continue;
    selected.push(backup);
    seen.add(backup.id);
  }
  return selected;
}

export function previewRecipients(options: {
  config: NotificationCenterConfig;
  employee: NotificationEmployeeRef;
  category: NotificationAlertCategory;
}): RecipientPreview {
  const effective = resolveEffectiveAlert(options);
  const people: RecipientPreviewPerson[] = [];

  if (effective.employeeSms) {
    people.push({
      name: options.employee.fullName,
      channel: "sms_immediate",
      role: "employee",
    });
  } else if (effective.enabled && effective.employeeChannel === "horora") {
    people.push({
      name: options.employee.fullName,
      channel: "horora",
      role: "employee",
    });
  }

  const matches = matchingNotificationRecipients(options);

  for (const recipient of matches) {
    const channel = effectiveRecipientChannel(effective.directionChannel, recipient.channel);
    if (channel === "none") continue;
    people.push({
      name: recipient.name,
      channel,
      role: "direction",
    });
    if (recipient.backupRecipientId) {
      const backup = options.config.recipients.find(
        (item) =>
          item.id === recipient.backupRecipientId &&
          item.organizationId === options.config.organizationId
      );
      if (backup) {
        const backupChannel = effectiveRecipientChannel(
          effective.directionChannel,
          backup.channel
        );
        if (backupChannel !== "none") {
          people.push({
            name: backup.name,
            channel: backupChannel,
            role: "backup",
          });
        }
      }
    }
  }

  const directionSms = people.some(
    (person) => person.role !== "employee" && person.channel === "sms_immediate"
  );
  const noDirectionRecipient =
    effective.directionSms &&
    !people.some((person) => person.role === "direction" || person.role === "backup");

  const lines = people.map((person) => {
    const via =
      person.channel === "sms_immediate"
        ? "SMS"
        : person.channel === "digest"
          ? "résumé"
          : person.channel === "horora"
            ? "HORORA"
            : "aucun SMS";
    return `${person.name} — ${via}`;
  });

  return {
    people,
    directionSms: directionSms && effective.enabled,
    hororaVisible: effective.recordAnomaly || effective.directionChannel === "horora",
    noDirectionRecipient,
    summary: lines.length > 0 ? lines.join(" · ") : "Aucun SMS. L'anomalie reste dans HORORA.",
  };
}

export type SendDecision = {
  sendEmployeeSms: boolean;
  sendDirectionSms: boolean;
  recordAnomaly: boolean;
  reason:
    | "send"
    | "outside_window"
    | "already_sent"
    | "response_received"
    | "not_covered"
    | "channel_off"
    | "frequency_limit"
    | "approved_absence"
    | "punch_not_required"
    | "real_punch_present"
    | "no_recipient"
    | "quiet_hours";
};

export function decideNotification(options: {
  config: NotificationCenterConfig;
  employee: NotificationEmployeeRef;
  category: NotificationAlertCategory;
  elapsedMinutes: number;
  alreadySent: boolean;
  responseReceived: boolean;
  approvedAbsence: boolean;
  realPunchPresent: boolean;
  punchRequiredBySchedule: boolean;
  employeeSmsSentToday: number;
  directionSmsSentToday: number;
  directionRecipientCount: number;
  /** Escalade Direction déjà émise pour cet incident. Distincte du rappel employé. */
  directionAlreadySent?: boolean;
  /** Minute civile du jour. Les heures de tranquillité ne s'appliquent que si elle est fournie. */
  nowMinutes?: number | null;
}): SendDecision {
  const effective = resolveEffectiveAlert({
    config: options.config,
    employee: options.employee,
    category: options.category,
  });
  const recordAnomaly = effective.recordAnomaly && !options.realPunchPresent;

  if (!employeeCovered(options.config, options.employee)) {
    return { sendEmployeeSms: false, sendDirectionSms: false, recordAnomaly: false, reason: "not_covered" };
  }
  if (options.approvedAbsence) {
    return { sendEmployeeSms: false, sendDirectionSms: false, recordAnomaly: false, reason: "approved_absence" };
  }
  if (effective.punchRequired && !options.punchRequiredBySchedule) {
    return { sendEmployeeSms: false, sendDirectionSms: false, recordAnomaly: false, reason: "punch_not_required" };
  }
  if (options.realPunchPresent) {
    return { sendEmployeeSms: false, sendDirectionSms: false, recordAnomaly: false, reason: "real_punch_present" };
  }
  if (options.responseReceived) {
    return { sendEmployeeSms: false, sendDirectionSms: false, recordAnomaly, reason: "response_received" };
  }
  if (isQuietHour(options.nowMinutes, options.config.quietHours)) {
    return { sendEmployeeSms: false, sendDirectionSms: false, recordAnomaly, reason: "quiet_hours" };
  }
  if (
    !isInsideSmsWindow({
      elapsedMinutes: options.elapsedMinutes,
      delayMinutes: effective.delayMinutes,
      catchupMaxMinutes: options.config.catchupMaxMinutes,
    })
  ) {
    return { sendEmployeeSms: false, sendDirectionSms: false, recordAnomaly, reason: "outside_window" };
  }
  if (!effective.enabled) {
    return { sendEmployeeSms: false, sendDirectionSms: false, recordAnomaly, reason: "channel_off" };
  }

  const employeeAlreadySent = options.alreadySent;
  const directionAlreadySent = options.directionAlreadySent === true;
  const directionDueAt =
    effective.delayMinutes > 0 ? effective.delayMinutes + 10 : effective.delayMinutes;
  const directionDue = options.elapsedMinutes >= directionDueAt;
  const employeeAllowed =
    effective.employeeSms &&
    !employeeAlreadySent &&
    options.employeeSmsSentToday < options.config.employeeDailySmsLimit;
  const directionWanted = effective.directionSms && directionDue && !directionAlreadySent;
  const directionAllowed =
    directionWanted &&
    options.directionRecipientCount > 0 &&
    options.directionSmsSentToday < options.config.directionDailySmsLimit;

  if (employeeAlreadySent && !directionAllowed) {
    return {
      sendEmployeeSms: false,
      sendDirectionSms: false,
      recordAnomaly,
      reason: "already_sent",
    };
  }

  if (
    effective.employeeSms &&
    !employeeAlreadySent &&
    options.employeeSmsSentToday >= options.config.employeeDailySmsLimit
  ) {
    return {
      sendEmployeeSms: false,
      sendDirectionSms: directionAllowed,
      recordAnomaly: true,
      reason: "frequency_limit",
    };
  }
  if (directionWanted && options.directionRecipientCount === 0) {
    return {
      sendEmployeeSms: employeeAllowed,
      sendDirectionSms: false,
      recordAnomaly: true,
      reason: employeeAllowed ? "no_recipient" : "no_recipient",
    };
  }

  return {
    sendEmployeeSms: employeeAllowed,
    sendDirectionSms: directionAllowed,
    recordAnomaly,
    reason: "send",
  };
}

const ALLOWED_TEMPLATE_VARS = new Set(["nom", "heure", "evenement", "lien"]);

export function renderSmsTemplate(
  template: string,
  variables: Record<string, string>
): { body: string; rejected: boolean } {
  const unknown = template.match(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g) ?? [];
  for (const token of unknown) {
    const name = token.replace(/[{}\s]/g, "");
    if (!ALLOWED_TEMPLATE_VARS.has(name)) {
      return { body: "", rejected: true };
    }
  }
  const body = template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, name: string) => {
    return variables[name] ?? "";
  });
  return { body: body.replace(/\s+/g, " ").trim(), rejected: false };
}

export function estimateSmsSegments(body: string): { characters: number; segments: number; unicode: boolean } {
  const unicode = /[^\u0000-\u007F]/.test(body);
  const perSegment = unicode ? 70 : 160;
  const characters = body.length;
  return {
    characters,
    unicode,
    segments: characters === 0 ? 0 : Math.ceil(characters / perSegment),
  };
}

export type SimulationStep = {
  atMinuteOffset: number;
  label: string;
  employeeSms: boolean;
  directionSms: boolean;
  recordAnomaly: boolean;
  stops: boolean;
};

export function simulateNotificationScenario(options: {
  config: NotificationCenterConfig;
  employee: NotificationEmployeeRef;
  category: NotificationAlertCategory;
  scheduledLabel: string;
  forgotten: boolean;
  responseAtMinute: number | null;
  /** Pointage réel apparu à ce décalage. Les rappels suivants s'arrêtent. */
  punchAtMinute?: number | null;
}): { steps: SimulationStep[]; sendsRealSms: false; messagePreview: string } {
  const effective = resolveEffectiveAlert(options);
  const preview = previewRecipients(options);
  const template =
    options.config.templates.fr[options.category] ??
    defaultSmsTemplates().fr[options.category] ??
    "HORORA : {{evenement}} à {{heure}}. {{lien}}";
  const rendered = renderSmsTemplate(template, {
    nom: options.employee.fullName,
    heure: options.scheduledLabel,
    evenement: notificationCategoryLabel(options.category),
    lien: "[lien]",
  });

  const offsets = [
    effective.delayMinutes,
    options.config.reminderDelayMinutes + 5,
    options.config.reminderDelayMinutes + 10,
  ];
  if (options.responseAtMinute != null) offsets.push(options.responseAtMinute);
  if (options.punchAtMinute != null) offsets.push(options.punchAtMinute);
  const unique = Array.from(new Set(offsets)).sort((a, b) => a - b);
  let employeeSent = false;
  let directionSent = false;
  const steps: SimulationStep[] = unique.map((offset) => {
    const decision = decideNotification({
      config: options.config,
      employee: options.employee,
      category: options.category,
      elapsedMinutes: offset,
      alreadySent: employeeSent,
      directionAlreadySent: directionSent,
      responseReceived:
        options.responseAtMinute != null && offset >= options.responseAtMinute,
      approvedAbsence: false,
      realPunchPresent:
        !options.forgotten ||
        (options.punchAtMinute != null && offset >= options.punchAtMinute),
      punchRequiredBySchedule: true,
      employeeSmsSentToday: employeeSent ? 1 : 0,
      directionSmsSentToday: directionSent ? 1 : 0,
      directionRecipientCount: preview.people.filter((person) => person.role !== "employee").length,
    });
    if (decision.sendEmployeeSms) employeeSent = true;
    if (decision.sendDirectionSms) directionSent = true;
    return {
      atMinuteOffset: offset,
      label:
        offset < 0
          ? "Rappel préventif"
          : offset === options.config.reminderDelayMinutes
            ? "Rappel interactif"
            : offset === options.config.reminderDelayMinutes + 5
              ? "Exception officielle"
              : "Alerte direction",
      employeeSms: decision.sendEmployeeSms,
      directionSms: decision.sendDirectionSms,
      recordAnomaly: decision.recordAnomaly,
      stops: options.responseAtMinute != null && offset >= options.responseAtMinute,
    };
  });

  return { steps, sendsRealSms: false, messagePreview: rendered.body };
}

const HISTORY_RESPONSE_LABEL: Record<string, string> = {
  scheduled: "À l'heure prévue",
  now: "Maintenant",
  still: "Toujours en cours",
  later: "Plus tard",
  not_started: "Pas encore commencé",
  other_time: "Autre heure",
  confirm_scheduled: "Heure prévue confirmée",
  moved: "Horaire modifié",
  verify: "Vérification demandée",
};

export type NotificationHistorySource = {
  id: string;
  employeeName: string;
  eventType: string;
  status: string | null;
  sentAt: string | null;
  createdAt: string | null;
  relatedTable: string | null;
  relatedId: string | null;
  metadata: Record<string, unknown>;
  recipientName: string | null;
};

export type NotificationHistoryView = {
  id: string;
  employeeName: string;
  eventType: string;
  recipient: string;
  channel: "SMS";
  scheduledAt: string | null;
  triggeredAt: string | null;
  status: SmsDeliveryClass;
  response: string | null;
  exceptionId: string | null;
  linkedEventId: string | null;
  providerSid: string | null;
  deliveryStatus: string | null;
};

function historyText(value: unknown, max = 120): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.includes("@") || /^\+?\d[\d\s()-]{6,}$/.test(text)) return null;
  return text.slice(0, max);
}

export function presentNotificationHistory(source: NotificationHistorySource): NotificationHistoryView {
  const delivery =
    typeof source.metadata.delivery_status === "string" ? source.metadata.delivery_status : null;
  const choice = historyText(source.metadata.choice, 40);
  const response =
    historyText(source.metadata.response_label) ??
    (choice && HISTORY_RESPONSE_LABEL[choice] ? HISTORY_RESPONSE_LABEL[choice] : null);
  const exceptionId = historyText(source.metadata.exception_id, 80);
  const linkedEventId =
    source.relatedTable === "horodateur_events" ? historyText(source.relatedId, 80) : null;
  return {
    id: source.id,
    employeeName: source.employeeName.trim() || "Employé",
    eventType: source.eventType,
    recipient: source.recipientName?.trim() || source.employeeName.trim() || "Employé",
    channel: "SMS",
    scheduledAt: historyText(source.metadata.scheduled_at, 40),
    triggeredAt: source.sentAt ?? source.createdAt,
    status: classifySmsDelivery({
      status: source.status,
      skipped: source.metadata.sms_skipped === true,
      deliveryStatus: delivery,
    }),
    response,
    exceptionId,
    linkedEventId,
    providerSid: historyText(source.metadata.provider_sid, 80),
    deliveryStatus: delivery,
  };
}

export function classifySmsDelivery(options: {
  status: string | null;
  skipped: boolean;
  deliveryStatus: string | null;
}): SmsDeliveryClass {
  if (options.skipped) return "skipped";
  const delivery = (options.deliveryStatus ?? "").toLowerCase();
  const status = (options.status ?? "").toLowerCase();
  if (delivery === "delivered") return "delivered";
  if (status === "failed" || delivery === "failed" || delivery === "undelivered") return "failed";
  if (status === "queued" || status === "pending") return "queued";
  if (status === "sent" || delivery === "accepted") return "accepted";
  if (!status) return "not_generated";
  return "sent";
}

export function smsDeliveryStatusLabel(status: SmsDeliveryClass): string {
  switch (status) {
    case "accepted":
      return "Accepté par le service SMS — livraison non confirmée";
    case "delivered":
      return "Livré";
    case "failed":
      return "Échoué";
    case "queued":
      return "En attente";
    case "skipped":
      return "Ignoré";
    case "sent":
      return "Envoyé";
    default:
      return "Non généré";
  }
}

export function sanitizeNotificationConfig(
  config: NotificationCenterConfig
): NotificationCenterConfig {
  const organizationId = config.organizationId;
  return {
    ...config,
    quietHours: sanitizeQuietHours(config.quietHours),
    recipients: config.recipients
      .filter((recipient) => recipient.organizationId === organizationId)
      .map((recipient) => ({ ...recipient, canApprove: false as const })),
    overrides: config.overrides.filter((item) => Number.isInteger(item.employeeId)),
  };
}

function sanitizeQuietHours(value: QuietHours | undefined): QuietHours {
  const fallback: QuietHours = { enabled: false, startMinutes: 22 * 60, endMinutes: 6 * 60 };
  if (!value) return fallback;
  const start = Number(value.startMinutes);
  const end = Number(value.endMinutes);
  if (!Number.isInteger(start) || start < 0 || start > 1439) return fallback;
  if (!Number.isInteger(end) || end < 0 || end > 1439) return fallback;
  return { enabled: value.enabled === true, startMinutes: start, endMinutes: end };
}

export function coverageSummary(options: {
  config: NotificationCenterConfig;
  employees: NotificationEmployeeRef[];
}): { covered: number; activeSmsCategories: number; recipients: number; text: string } {
  const covered = options.employees.filter((employee) => employeeCovered(options.config, employee)).length;
  const activeSmsCategories = NOTIFICATION_ALERT_CATEGORIES.filter((category) => {
    const ruleForCategory = options.config.categories[category];
    return (
      ruleForCategory.enabled &&
      (ruleForCategory.employeeChannel === "sms_immediate" ||
        ruleForCategory.directionChannel === "sms_immediate")
    );
  }).length;
  const recipients = options.config.recipients.filter(
    (recipient) => recipient.organizationId === options.config.organizationId
  ).length;
  return {
    covered,
    activeSmsCategories,
    recipients,
    text: `${covered} employés couverts — ${activeSmsCategories} catégories SMS actives — ${recipients} responsables désignés.`,
  };
}
