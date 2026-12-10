import "server-only";

import { countsAsRealExpectedPunch } from "@/app/lib/horodateur-expected-punch-missing.shared";
import { isEmployeeAbsentOnCalendarDate } from "@/app/lib/employee-leave-period.shared";
import { sendSmsToPhone } from "@/app/lib/notifications";
import {
  categoryForPunchEvent,
  decideNotification,
  directionSmsRecipients,
  minutesAfterScheduled,
  previewRecipients,
  renderSmsTemplate,
  type NotificationEmployeeRef,
} from "@/app/lib/horodateur-premium-2027/notification-policy.shared";
import { loadNotificationCenter } from "@/app/lib/horodateur-premium-2027/notification-center.server";
import {
  createSmsActionLink,
  hasSmsReminderStop,
} from "@/app/lib/horodateur-premium-2027/sms-action.server";
import { isInteractivePunchEvent } from "@/app/lib/horodateur-premium-2027/interactive-choices.shared";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";
import {
  insertHorodateurSmsAlertLog,
  listActiveEmployees,
  listEventsForEmployee,
} from "@/app/lib/horodateur-v1/repository";
import { resolveExpectedPunchScheduleItems } from "@/app/lib/horodateur-v1/service";

function torontoContext(now = new Date()) {
  const time = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const map = Object.fromEntries(time.map((part) => [part.type, part.value]));
  const weekday = new Intl.DateTimeFormat("fr-CA", {
    timeZone: "America/Toronto",
    weekday: "long",
  })
    .format(now)
    .toLowerCase();
  return {
    workDate: `${map.year}-${map.month}-${map.day}`,
    weekday,
    currentMinutes: Number(map.hour) * 60 + Number(map.minute),
  };
}

async function approvedAbsenceIds(workDate: string): Promise<Set<number>> {
  const absent = new Set<number>();
  try {
    const supabase = createAdminSupabaseClient();
    const { data, error } = await supabase
      .from("employee_leave_periods")
      .select("employee_id, status, start_date, end_date, expected_return_date, is_indefinite")
      .eq("status", "active");
    if (error || !data) return absent;
    for (const row of data) {
      if (isEmployeeAbsentOnCalendarDate(row, workDate)) absent.add(row.employee_id);
    }
  } catch {
    return absent;
  }
  return absent;
}

async function smsSentToday(employeeId: number, workDate: string): Promise<number> {
  try {
    const supabase = createAdminSupabaseClient();
    const { count, error } = await supabase
      .from("sms_alerts_log")
      .select("id", { count: "exact", head: true })
      .eq("chauffeur_id", employeeId)
      .eq("status", "sent")
      .eq("metadata->>work_date", workDate);
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

export async function processPremiumPunchSms(): Promise<{
  preventive: number;
  direction: number;
}> {
  const now = new Date();
  const { workDate, weekday, currentMinutes } = torontoContext(now);
  const employees = await listActiveEmployees();
  const absent = await approvedAbsenceIds(workDate);
  let preventive = 0;
  let direction = 0;
  const configCache = new Map<string, Awaited<ReturnType<typeof loadNotificationCenter>>>();

  for (const employee of employees) {
    if (!employee.active || !employee.organizationId) continue;
    const organizationId = employee.organizationId;
    let loaded = configCache.get(organizationId);
    if (!loaded) {
      loaded = await loadNotificationCenter(organizationId);
      configCache.set(organizationId, loaded);
    }
    const config = loaded.config;
    const items = resolveExpectedPunchScheduleItems({ employee, weekdayFr: weekday });
    const events = await listEventsForEmployee({
      employeeId: employee.employeeId,
      workDate,
      statuses: ["normal", "approuve", "en_attente"],
    });
    const person: NotificationEmployeeRef = {
      employeeId: employee.employeeId,
      fullName: employee.fullName ?? "Employé",
      organizationId,
      team: null,
      department: null,
      active: true,
      hasFixedEnd: Boolean(employee.scheduleEnd),
    };
    const sentToday = await smsSentToday(employee.employeeId, workDate);

    for (const expected of items) {
      if (!isInteractivePunchEvent(expected.eventType)) continue;
      const elapsed = minutesAfterScheduled(currentMinutes, expected.scheduledMinutes);
      const realPunch = events.some((event) =>
        countsAsRealExpectedPunch(event, expected.eventType)
      );
      const stopped = await hasSmsReminderStop({
        organizationId,
        employeeId: employee.employeeId,
        eventType: expected.eventType,
        workDate,
      });

      if (expected.eventType === "quart_fin") {
        const preventiveAlready = await alreadyAlert(
          employee.employeeId,
          workDate,
          "horodateur_preventive:quart_fin"
        );
        const decision = decideNotification({
          config,
          employee: person,
          category: "preventive_shift_end",
          elapsedMinutes: elapsed,
          alreadySent: preventiveAlready,
          responseReceived: stopped,
          approvedAbsence: absent.has(employee.employeeId),
          realPunchPresent: realPunch,
          punchRequiredBySchedule: true,
          employeeSmsSentToday: sentToday,
          directionSmsSentToday: sentToday,
          directionRecipientCount: 0,
        });
        const already = await alreadyAlert(employee.employeeId, workDate, "horodateur_preventive:quart_fin");
        if (decision.sendEmployeeSms && employee.phoneNumber) {
          const link = await createSmsActionLink({
            organizationId,
            employeeId: employee.employeeId,
            audience: "employee",
            recipientRef: String(employee.employeeId),
            eventType: "quart_fin",
            workDate,
            scheduledLabel: expected.scheduledLabel,
            ttlMinutes: config.tokenTtlMinutes,
          });
          const rendered = renderSmsTemplate(
            config.templates.fr.preventive_shift_end,
            {
              nom: person.fullName,
              heure: expected.scheduledLabel,
              evenement: "fin de quart",
              lien: link ?? "",
            }
          );
          if (!rendered.rejected) {
            const sms = await sendSmsToPhone({ phone: employee.phoneNumber, body: rendered.body });
            await insertHorodateurSmsAlertLog({
              userId: employee.authUserId,
              chauffeurId: employee.employeeId,
              companyContext: employee.primaryCompany,
              alertType: "horodateur_preventive:quart_fin",
              message: expected.scheduledLabel,
              status: sms.sent ? "sent" : "failed",
              relatedTable: "horodateur_events",
              relatedId: null,
              metadata: {
                work_date: workDate,
                event_type: "quart_fin",
                scheduled_at: expected.scheduledLabel,
                sms_skipped: sms.skipped,
                sms_reason: sms.reason,
                delivery_status: sms.sent ? "accepted" : sms.skipped ? "skipped" : "failed",
                provider_sid: sms.providerSid ?? null,
              },
              sentAt: sms.sent ? new Date().toISOString() : null,
            });
            if (sms.sent) preventive += 1;
          }
        }
      }

      const category = categoryForPunchEvent(expected.eventType, "missing");
      if (!category || (category !== "missing_entry" && category !== "missing_exit")) continue;
      const priorityAt = config.reminderDelayMinutes + 10;
      if (elapsed < priorityAt || elapsed > priorityAt + config.catchupMaxMinutes) continue;
      const preview = previewRecipients({ config, employee: person, category });
      const decision = decideNotification({
        config,
        employee: person,
        category,
        elapsedMinutes: elapsed,
        alreadySent: false,
        responseReceived: stopped,
        approvedAbsence: absent.has(employee.employeeId),
        realPunchPresent: realPunch,
        punchRequiredBySchedule: true,
        employeeSmsSentToday: sentToday,
        directionSmsSentToday: 0,
        directionRecipientCount: preview.people.filter((item) => item.role !== "employee" && item.channel === "sms_immediate").length,
      });
      if (!decision.sendDirectionSms) continue;
      const alertType = `horodateur_direction_expected_punch:${expected.eventType}`;
      const recipients = directionSmsRecipients({ config, employee: person, category });
      for (const recipient of recipients) {
      if (!recipient.employeeId) continue;
      if (await alreadyAlert(employee.employeeId, workDate, alertType, recipient.id)) continue;
      const sentToRecipient = await directionSmsSentToday(recipient.id, workDate);
      if (sentToRecipient >= config.directionDailySmsLimit) continue;
      const phone = await phoneForEmployee(recipient.employeeId, organizationId);
      const link = await createSmsActionLink({
        organizationId,
        employeeId: employee.employeeId,
        audience: "direction",
        recipientRef: recipient.id,
        eventType: expected.eventType,
        workDate,
        scheduledLabel: expected.scheduledLabel,
        ttlMinutes: config.tokenTtlMinutes,
      });
      const templateKey = category === "missing_entry" ? "direction_missing_entry" : "direction_missing_exit";
      const rendered = renderSmsTemplate(config.templates.fr[templateKey] ?? "", {
        nom: person.fullName,
        heure: expected.scheduledLabel,
        evenement: category,
        lien: link ?? "",
      });
      if (!phone || rendered.rejected) {
        await insertHorodateurSmsAlertLog({
          userId: null,
          chauffeurId: employee.employeeId,
          companyContext: employee.primaryCompany,
          alertType,
          message: expected.scheduledLabel,
          status: "failed",
          relatedTable: null,
          relatedId: null,
          metadata: {
            work_date: workDate,
            scheduled_at: expected.scheduledLabel,
            sms_skipped: true,
            sms_reason: phone ? "template_rejected" : "no_recipient_phone",
            delivery_status: "skipped",
          },
        });
        continue;
      }
      const sms = await sendSmsToPhone({ phone, body: rendered.body });
      await insertHorodateurSmsAlertLog({
        userId: null,
        chauffeurId: employee.employeeId,
        companyContext: employee.primaryCompany,
        alertType,
        message: expected.scheduledLabel,
        status: sms.sent ? "sent" : "failed",
        relatedTable: null,
        relatedId: null,
        metadata: {
          work_date: workDate,
          scheduled_at: expected.scheduledLabel,
          sms_skipped: sms.skipped,
          sms_reason: sms.reason,
          delivery_status: sms.sent ? "accepted" : "failed",
          provider_sid: sms.providerSid ?? null,
          recipient_employee_id: recipient.employeeId,
          recipient_id: recipient.id,
        },
        sentAt: sms.sent ? new Date().toISOString() : null,
      });
      if (sms.sent) direction += 1;
      }
    }
  }

  return { preventive, direction };
}

async function alreadyAlert(
  employeeId: number,
  workDate: string,
  alertType: string,
  recipientId?: string
) {
  const supabase = createAdminSupabaseClient();
  let query = supabase
    .from("sms_alerts_log")
    .select("id", { count: "exact", head: true })
    .eq("chauffeur_id", employeeId)
    .eq("alert_type", alertType)
    .eq("metadata->>work_date", workDate);
  if (recipientId) query = query.eq("metadata->>recipient_id", recipientId);
  const { count, error } = await query;
  if (error) return true;
  return (count ?? 0) > 0;
}

async function directionSmsSentToday(recipientId: string, workDate: string): Promise<number> {
  try {
    const supabase = createAdminSupabaseClient();
    const { count, error } = await supabase
      .from("sms_alerts_log")
      .select("id", { count: "exact", head: true })
      .eq("status", "sent")
      .eq("metadata->>recipient_id", recipientId)
      .eq("metadata->>work_date", workDate);
    if (error) return configSafeLimit();
    return count ?? 0;
  } catch {
    return configSafeLimit();
  }
}

function configSafeLimit() {
  return Number.MAX_SAFE_INTEGER;
}

async function phoneForEmployee(employeeId: number, organizationId: string) {
  const supabase = createAdminSupabaseClient();
  const { data, error } = await supabase
    .from("chauffeurs")
    .select("telephone")
    .eq("id", employeeId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error || !data) return null;
  return typeof data.telephone === "string" ? data.telephone : null;
}
