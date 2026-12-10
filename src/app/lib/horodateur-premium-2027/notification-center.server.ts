import "server-only";

import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";
import {
  classifySmsDelivery,
  defaultNotificationCenterConfig,
  sanitizeNotificationConfig,
  type NotificationCenterConfig,
} from "@/app/lib/horodateur-premium-2027/notification-policy.shared";

const CENTER = "horodateur_notification_center";
const AUDIT = "horodateur_notification_center_audit";

function missingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const message = String(error.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    message.includes("does not exist") ||
    message.includes("could not find")
  );
}

function asConfig(organizationId: string, value: unknown): NotificationCenterConfig {
  const fallback = defaultNotificationCenterConfig(organizationId);
  if (!value || typeof value !== "object" || Array.isArray(value)) return fallback;
  const record = value as Partial<NotificationCenterConfig>;
  return sanitizeNotificationConfig({
    ...fallback,
    ...record,
    version: 1,
    organizationId,
    categories: { ...fallback.categories, ...(record.categories ?? {}) },
    coverage: { ...fallback.coverage, ...(record.coverage ?? {}) },
    templates: {
      fr: { ...fallback.templates.fr, ...(record.templates?.fr ?? {}) },
      en: { ...fallback.templates.en, ...(record.templates?.en ?? {}) },
    },
    teamRules: Array.isArray(record.teamRules) ? record.teamRules : [],
    overrides: Array.isArray(record.overrides) ? record.overrides : [],
    recipients: Array.isArray(record.recipients) ? record.recipients : [],
  });
}

export async function loadNotificationCenter(organizationId: string): Promise<{
  config: NotificationCenterConfig;
  persisted: boolean;
}> {
  const fallback = defaultNotificationCenterConfig(organizationId);
  try {
    const supabase = createAdminSupabaseClient();
    const { data, error } = await supabase
      .from(CENTER)
      .select("config")
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (error) {
      if (missingTable(error)) return { config: fallback, persisted: false };
      throw error;
    }
    if (!data?.config) return { config: fallback, persisted: false };
    return { config: asConfig(organizationId, data.config), persisted: true };
  } catch (error) {
    if (missingTable(error as { code?: string; message?: string })) {
      return { config: fallback, persisted: false };
    }
    throw error;
  }
}

export async function saveNotificationCenter(options: {
  organizationId: string;
  actorUserId: string;
  config: NotificationCenterConfig;
}): Promise<NotificationCenterConfig> {
  const next = sanitizeNotificationConfig({
    ...options.config,
    organizationId: options.organizationId,
    version: 1,
  });
  const supabase = createAdminSupabaseClient();
  const current = await loadNotificationCenter(options.organizationId);
  const { error } = await supabase.from(CENTER).upsert({
    organization_id: options.organizationId,
    config: next,
    updated_at: new Date().toISOString(),
    updated_by: options.actorUserId,
  });
  if (error) throw error;
  await supabase.from(AUDIT).insert({
    organization_id: options.organizationId,
    changed_by: options.actorUserId,
    previous_config: current.persisted ? current.config : null,
    next_config: next,
  });
  return next;
}

export async function listNotificationConfigAudit(organizationId: string) {
  const supabase = createAdminSupabaseClient();
  const { data, error } = await supabase
    .from(AUDIT)
    .select("id, created_at, changed_by")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) {
    if (missingTable(error)) return [];
    throw error;
  }
  return data ?? [];
}

export async function restoreNotificationConfig(options: {
  organizationId: string;
  actorUserId: string;
  auditId: string;
}): Promise<NotificationCenterConfig | null> {
  const supabase = createAdminSupabaseClient();
  const { data, error } = await supabase
    .from(AUDIT)
    .select("previous_config, next_config")
    .eq("id", options.auditId)
    .eq("organization_id", options.organizationId)
    .maybeSingle();
  if (error || !data) return null;
  const source = data.previous_config ?? data.next_config;
  if (!source) return null;
  return saveNotificationCenter({
    organizationId: options.organizationId,
    actorUserId: options.actorUserId,
    config: asConfig(options.organizationId, source),
  });
}

export type NotificationHistoryRow = {
  id: string;
  employeeName: string;
  eventType: string;
  channel: "SMS";
  scheduledAt: string | null;
  triggeredAt: string | null;
  status: ReturnType<typeof classifySmsDelivery>;
  providerSid: string | null;
  deliveryStatus: string | null;
};

export async function listNotificationHistory(organizationId: string): Promise<NotificationHistoryRow[]> {
  const supabase = createAdminSupabaseClient();
  const { data: people, error: peopleError } = await supabase
    .from("chauffeurs")
    .select("id, nom")
    .eq("organization_id", organizationId);
  if (peopleError) throw peopleError;
  const names = new Map<number, string>();
  const ids: number[] = [];
  for (const person of people ?? []) {
    ids.push(person.id);
    names.set(person.id, person.nom ?? "Employé");
  }
  if (ids.length === 0) return [];
  const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from("sms_alerts_log")
    .select("id, chauffeur_id, alert_type, status, sent_at, created_at, metadata")
    .in("chauffeur_id", ids)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data ?? []).map((row) => {
    const metadata = (row.metadata ?? {}) as Record<string, unknown>;
    const delivery =
      typeof metadata.delivery_status === "string" ? metadata.delivery_status : null;
    return {
      id: String(row.id),
      employeeName: names.get(row.chauffeur_id) ?? "Employé",
      eventType: String(row.alert_type ?? ""),
      channel: "SMS" as const,
      scheduledAt: typeof metadata.scheduled_at === "string" ? metadata.scheduled_at : null,
      triggeredAt: row.sent_at ?? row.created_at ?? null,
      status: classifySmsDelivery({
        status: row.status,
        skipped: metadata.sms_skipped === true,
        deliveryStatus: delivery,
      }),
      providerSid: typeof metadata.provider_sid === "string" ? metadata.provider_sid : null,
      deliveryStatus: delivery,
    };
  });
}

export type NotificationEmployeeOption = {
  employeeId: number;
  fullName: string;
  team: string | null;
  department: string | null;
  active: boolean;
  hasFixedEnd: boolean;
};

export async function listNotificationEmployees(
  organizationId: string
): Promise<NotificationEmployeeOption[]> {
  const supabase = createAdminSupabaseClient();
  const { data, error } = await supabase
    .from("chauffeurs")
    .select("id, nom, fonctions, actif, schedule_end, schedule_active")
    .eq("organization_id", organizationId)
    .order("nom", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => {
    const team = typeof row.fonctions === "string" && row.fonctions.trim() ? row.fonctions.trim() : null;
    return {
      employeeId: row.id,
      fullName: row.nom ?? "Employé",
      team,
      department: team,
      active: row.actif !== false,
      hasFixedEnd: Boolean(row.schedule_active !== false && row.schedule_end),
    };
  });
}
