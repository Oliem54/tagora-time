import { describe, expect, it } from "vitest";

import { countsAsRealExpectedPunch } from "@/app/lib/horodateur-expected-punch-missing.shared";
import {
  choiceStopsReminders,
  interactiveChoices,
} from "@/app/lib/horodateur-premium-2027/interactive-choices.shared";
import {
  classifySmsDelivery,
  presentNotificationHistory,
  coverageSummary,
  decideNotification,
  defaultNotificationCenterConfig,
  directionSmsRecipients,
  employeeCovered,
  estimateSmsSegments,
  isInsideSmsWindow,
  minutesAfterScheduled,
  previewRecipients,
  renderSmsTemplate,
  resolveEffectiveAlert,
  sanitizeNotificationConfig,
  simulateNotificationScenario,
  type NotificationEmployeeRef,
} from "@/app/lib/horodateur-premium-2027/notification-policy.shared";

const ORG = "org-a";

function employee(partial: Partial<NotificationEmployeeRef> = {}): NotificationEmployeeRef {
  return {
    employeeId: 21,
    fullName: "Vincent Blouin",
    organizationId: ORG,
    team: "Livraison",
    department: "Opérations",
    active: true,
    hasFixedEnd: true,
    ...partial,
  };
}

describe("premium notification policy", () => {
  it("places the preventive reminder five minutes before the end and refuses a late catch-up", () => {
    expect(minutesAfterScheduled(15 * 60 + 26, 15 * 60 + 30)).toBe(-4);
    expect(
      isInsideSmsWindow({ elapsedMinutes: -4, delayMinutes: -5, catchupMaxMinutes: 10 })
    ).toBe(true);
    expect(
      isInsideSmsWindow({ elapsedMinutes: 30, delayMinutes: 5, catchupMaxMinutes: 10 })
    ).toBe(false);
  });

  it("keeps a night shift reminder after midnight", () => {
    expect(minutesAfterScheduled(4, 23 * 60 + 50)).toBe(14);
  });

  it("does not treat an automatic pending exit as a real punch", () => {
    expect(
      countsAsRealExpectedPunch(
        { event_type: "quart_fin", source_kind: "automatique", actor_role: "systeme" },
        "quart_fin"
      )
    ).toBe(false);
  });

  it("covers every active employee, a team, or an individual exclusion", () => {
    const config = defaultNotificationCenterConfig(ORG);
    expect(employeeCovered(config, employee())).toBe(true);
    config.coverage = {
      mode: "team",
      employeeIds: [],
      departments: [],
      teams: ["Livraison"],
      excludedEmployeeIds: [],
    };
    expect(employeeCovered(config, employee())).toBe(true);
    expect(employeeCovered(config, employee({ team: "Bureau" }))).toBe(false);
    config.coverage.excludedEmployeeIds = [21];
    expect(employeeCovered(config, employee())).toBe(false);
  });

  it("lets an individual override replace an optional team setting, not a compliance record", () => {
    const config = defaultNotificationCenterConfig(ORG);
    config.teamRules = [
      {
        team: "Livraison",
        categories: { missing_meal_end: { enabled: true, employeeChannel: "sms_immediate" } },
      },
    ];
    config.overrides = [
      {
        employeeId: 21,
        categories: {
          missing_meal_end: { enabled: false },
          missing_exit: { enabled: false, employeeChannel: "none" },
        },
      },
    ];
    const meal = resolveEffectiveAlert({
      config,
      employee: employee(),
      category: "missing_meal_end",
    });
    const exit = resolveEffectiveAlert({
      config,
      employee: employee(),
      category: "missing_exit",
    });
    expect(meal.enabled).toBe(false);
    expect(meal.source).toBe("individual");
    expect(exit.recordAnomaly).toBe(true);
    expect(exit.employeeSms).toBe(false);
    expect(exit.source).toBe("compliance");
  });

  it("turns preventive SMS off when the employee has no fixed end", () => {
    const config = defaultNotificationCenterConfig(ORG);
    const effective = resolveEffectiveAlert({
      config,
      employee: employee({ hasFixedEnd: false }),
      category: "preventive_shift_end",
    });
    expect(effective.employeeSms).toBe(false);
  });

  it("routes one named manager and nobody else", () => {
    const config = defaultNotificationCenterConfig(ORG);
    config.categories.missing_exit.directionChannel = "sms_immediate";
    config.recipients = [
      {
        id: "dominic",
        name: "Dominic Légaré",
        organizationId: ORG,
        employeeId: 4,
        categories: ["missing_exit"],
        channel: "sms_immediate",
        employeeIds: [21],
        teams: [],
        departments: [],
        backupRecipientId: null,
        canApprove: false,
      },
      {
        id: "other",
        name: "Autre gestionnaire",
        organizationId: ORG,
        employeeId: 8,
        categories: ["missing_exit"],
        channel: "sms_immediate",
        employeeIds: [99],
        teams: [],
        departments: [],
        backupRecipientId: null,
        canApprove: false,
      },
    ];
    const preview = previewRecipients({
      config,
      employee: employee(),
      category: "missing_exit",
    });
    expect(preview.people.map((person) => person.name)).toEqual([
      "Vincent Blouin",
      "Dominic Légaré",
    ]);
    expect(preview.directionSms).toBe(true);
  });

  it("does not announce a text when direction stays in HORORA", () => {
    const config = defaultNotificationCenterConfig(ORG);
    config.recipients = [
      {
        id: "yves",
        name: "Yves",
        organizationId: ORG,
        employeeId: 4,
        categories: ["missing_exit"],
        channel: "sms_immediate",
        employeeIds: [21],
        teams: [],
        departments: [],
        backupRecipientId: null,
        canApprove: false,
      },
    ];
    const preview = previewRecipients({
      config,
      employee: employee(),
      category: "missing_exit",
    });
    expect(preview.people.find((person) => person.name === "Yves")?.channel).toBe("horora");
    expect(preview.directionSms).toBe(false);
    expect(directionSmsRecipients({ config, employee: employee(), category: "missing_exit" })).toEqual(
      []
    );
  });

  it("selects every matching manager for a direction text", () => {
    const config = defaultNotificationCenterConfig(ORG);
    config.categories.missing_exit.directionChannel = "sms_immediate";
    config.recipients = [
      {
        id: "one",
        name: "Un",
        organizationId: ORG,
        employeeId: 4,
        categories: ["missing_exit"],
        channel: "sms_immediate",
        employeeIds: [21],
        teams: [],
        departments: [],
        backupRecipientId: null,
        canApprove: false,
      },
      {
        id: "two",
        name: "Deux",
        organizationId: ORG,
        employeeId: 8,
        categories: ["missing_exit"],
        channel: "sms_immediate",
        employeeIds: [21],
        teams: [],
        departments: [],
        backupRecipientId: null,
        canApprove: false,
      },
    ];
    expect(
      directionSmsRecipients({ config, employee: employee(), category: "missing_exit" }).map(
        (recipient) => recipient.id
      )
    ).toEqual(["one", "two"]);
  });

  it("keeps the alert in HORORA when no direction recipient is configured", () => {
    const config = defaultNotificationCenterConfig(ORG);
    config.categories.missing_exit.directionChannel = "sms_immediate";
    const decision = decideNotification({
      config,
      employee: employee(),
      category: "missing_exit",
      elapsedMinutes: 15,
      alreadySent: false,
      responseReceived: false,
      approvedAbsence: false,
      realPunchPresent: false,
      punchRequiredBySchedule: true,
      employeeSmsSentToday: 0,
      directionSmsSentToday: 0,
      directionRecipientCount: 0,
    });
    expect(decision.sendDirectionSms).toBe(false);
    expect(decision.recordAnomaly).toBe(true);
    expect(decision.reason).toBe("no_recipient");
  });

  it("sends one reminder, then stops after a response or a duplicate cron", () => {
    const config = defaultNotificationCenterConfig(ORG);
    const first = decideNotification({
      config,
      employee: employee(),
      category: "missing_exit",
      elapsedMinutes: 5,
      alreadySent: false,
      responseReceived: false,
      approvedAbsence: false,
      realPunchPresent: false,
      punchRequiredBySchedule: true,
      employeeSmsSentToday: 0,
      directionSmsSentToday: 0,
      directionRecipientCount: 0,
    });
    const duplicate = decideNotification({
      config,
      employee: employee(),
      category: "missing_exit",
      elapsedMinutes: 6,
      alreadySent: true,
      responseReceived: false,
      approvedAbsence: false,
      realPunchPresent: false,
      punchRequiredBySchedule: true,
      employeeSmsSentToday: 1,
      directionSmsSentToday: 0,
      directionRecipientCount: 0,
    });
    const answered = decideNotification({
      config,
      employee: employee(),
      category: "missing_exit",
      elapsedMinutes: 8,
      alreadySent: false,
      responseReceived: true,
      approvedAbsence: false,
      realPunchPresent: false,
      punchRequiredBySchedule: true,
      employeeSmsSentToday: 1,
      directionSmsSentToday: 0,
      directionRecipientCount: 0,
    });
    expect(first.sendEmployeeSms).toBe(true);
    expect(duplicate.sendEmployeeSms).toBe(false);
    expect(duplicate.reason).toBe("already_sent");
    expect(answered.sendEmployeeSms).toBe(false);
    expect(answered.reason).toBe("response_received");
  });

  it("still escalates to direction after the employee reminder was sent", () => {
    const config = defaultNotificationCenterConfig(ORG);
    config.categories.missing_exit.directionChannel = "sms_immediate";
    const reminder = decideNotification({
      config,
      employee: employee(),
      category: "missing_exit",
      elapsedMinutes: 5,
      alreadySent: false,
      responseReceived: false,
      approvedAbsence: false,
      realPunchPresent: false,
      punchRequiredBySchedule: true,
      employeeSmsSentToday: 0,
      directionSmsSentToday: 0,
      directionRecipientCount: 1,
    });
    const escalation = decideNotification({
      config,
      employee: employee(),
      category: "missing_exit",
      elapsedMinutes: 15,
      alreadySent: true,
      directionAlreadySent: false,
      responseReceived: false,
      approvedAbsence: false,
      realPunchPresent: false,
      punchRequiredBySchedule: true,
      employeeSmsSentToday: 1,
      directionSmsSentToday: 0,
      directionRecipientCount: 1,
    });
    expect(reminder.sendEmployeeSms).toBe(true);
    expect(reminder.sendDirectionSms).toBe(false);
    expect(escalation.sendEmployeeSms).toBe(false);
    expect(escalation.sendDirectionSms).toBe(true);
    expect(escalation.reason).toBe("send");
  });

  it("keeps a critical anomaly visible when the SMS frequency limit is reached", () => {
    const config = defaultNotificationCenterConfig(ORG);
    config.employeeDailySmsLimit = 1;
    const decision = decideNotification({
      config,
      employee: employee(),
      category: "missing_exit",
      elapsedMinutes: 5,
      alreadySent: false,
      responseReceived: false,
      approvedAbsence: false,
      realPunchPresent: false,
      punchRequiredBySchedule: true,
      employeeSmsSentToday: 1,
      directionSmsSentToday: 0,
      directionRecipientCount: 0,
    });
    expect(decision.sendEmployeeSms).toBe(false);
    expect(decision.recordAnomaly).toBe(true);
    expect(decision.reason).toBe("frequency_limit");
  });

  it("does not notify an approved absence or a punch that is not required", () => {
    const config = defaultNotificationCenterConfig(ORG);
    config.categories.missing_break_start.enabled = true;
    config.categories.missing_break_start.employeeChannel = "sms_immediate";
    const absence = decideNotification({
      config,
      employee: employee(),
      category: "missing_break_start",
      elapsedMinutes: 5,
      alreadySent: false,
      responseReceived: false,
      approvedAbsence: true,
      realPunchPresent: false,
      punchRequiredBySchedule: true,
      employeeSmsSentToday: 0,
      directionSmsSentToday: 0,
      directionRecipientCount: 0,
    });
    const optional = decideNotification({
      config,
      employee: employee(),
      category: "missing_break_start",
      elapsedMinutes: 5,
      alreadySent: false,
      responseReceived: false,
      approvedAbsence: false,
      realPunchPresent: false,
      punchRequiredBySchedule: false,
      employeeSmsSentToday: 0,
      directionSmsSentToday: 0,
      directionRecipientCount: 0,
    });
    expect(absence.reason).toBe("approved_absence");
    expect(optional.reason).toBe("punch_not_required");
  });

  it("drops a recipient from another organization", () => {
    const config = defaultNotificationCenterConfig(ORG);
    config.recipients = [
      {
        id: "foreign",
        name: "Externe",
        organizationId: "org-b",
        employeeId: 3,
        categories: ["missing_exit"],
        channel: "sms_immediate",
        employeeIds: [],
        teams: [],
        departments: [],
        backupRecipientId: null,
        canApprove: false,
      },
    ];
    const clean = sanitizeNotificationConfig(config);
    expect(clean.recipients).toHaveLength(0);
  });

  it("renders only the allowed template variables and estimates segments", () => {
    const ok = renderSmsTemplate("HORORA : {{nom}} à {{heure}}. {{lien}}", {
      nom: "Vincent",
      heure: "15:30",
      lien: "[lien]",
    });
    const rejected = renderSmsTemplate("{{telephone}} {{token}}", {});
    expect(ok.rejected).toBe(false);
    expect(ok.body).toContain("Vincent");
    expect(rejected.rejected).toBe(true);
    expect(estimateSmsSegments(ok.body).segments).toBeGreaterThan(0);
  });

  it("simulates a forgotten exit without sending", () => {
    const config = defaultNotificationCenterConfig(ORG);
    const result = simulateNotificationScenario({
      config,
      employee: employee(),
      category: "missing_exit",
      scheduledLabel: "15:30",
      forgotten: true,
      responseAtMinute: 8,
    });
    expect(result.sendsRealSms).toBe(false);
    expect(result.messagePreview).toContain("15:30");
    expect(result.steps.some((step) => step.employeeSms)).toBe(true);
    expect(result.steps.some((step) => step.stops)).toBe(true);
  });

  it("classifies Twilio acceptance separately from handset delivery", () => {
    expect(classifySmsDelivery({ status: "sent", skipped: false, deliveryStatus: "accepted" })).toBe(
      "accepted"
    );
    expect(classifySmsDelivery({ status: "sent", skipped: false, deliveryStatus: "delivered" })).toBe(
      "delivered"
    );
    expect(classifySmsDelivery({ status: "failed", skipped: false, deliveryStatus: null })).toBe(
      "failed"
    );
    expect(classifySmsDelivery({ status: "sent", skipped: true, deliveryStatus: null })).toBe(
      "skipped"
    );
  });

  it("presents a fixture history row without treating Twilio acceptance as delivery", () => {
    const view = presentNotificationHistory({
      id: "log-1",
      employeeName: "Vincent Blouin",
      eventType: "missing_exit",
      status: "sent",
      sentAt: "2026-12-09T20:15:00.000Z",
      createdAt: "2026-12-09T20:15:00.000Z",
      relatedTable: "horodateur_events",
      relatedId: "event-21",
      metadata: {
        scheduled_at: "15:30",
        delivery_status: "accepted",
        provider_sid: "SM-fixture",
        choice: "confirm_scheduled",
        exception_id: "exception-21",
        phone: "+15145550100",
      },
      recipientName: "Dominic Légaré",
    });
    expect(view).toMatchObject({
      recipient: "Dominic Légaré",
      channel: "SMS",
      scheduledAt: "15:30",
      status: "accepted",
      response: "Heure prévue confirmée",
      exceptionId: "exception-21",
      linkedEventId: "event-21",
      providerSid: "SM-fixture",
      deliveryStatus: "accepted",
    });
    expect(JSON.stringify(view)).not.toContain("+1514");
  });

  it("summarizes the active configuration", () => {
    const config = defaultNotificationCenterConfig(ORG);
    const summary = coverageSummary({ config, employees: [employee(), employee({ employeeId: 7 })] });
    expect(summary.covered).toBe(2);
    expect(summary.text).toContain("2 employés couverts");
  });

  it("offers the scheduled exit time and keeps a past declaration distinct from a live punch", () => {
    const choices = interactiveChoices({
      audience: "employee",
      eventType: "quart_fin",
      scheduledLabel: "15:30",
    });
    expect(choices.map((item) => item.label)).toContain("J'ai terminé à 15 h 30.");
    expect(choices.find((item) => item.choice === "now")?.effect).toBe("redirect_to_existing_punch");
    expect(choices.find((item) => item.choice === "scheduled")?.effect).toBe("declaration_only");
    expect(choiceStopsReminders("still")).toBe(true);
    expect(choiceStopsReminders("now")).toBe(false);
  });
});
