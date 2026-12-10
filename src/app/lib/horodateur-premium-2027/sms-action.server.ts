import "server-only";

import { createHash, randomBytes } from "node:crypto";

import {
  appendSmsDeclaration,
  parseAutoMissingExpectedPunchMarker,
  smsDeclarationLine,
} from "@/app/lib/horodateur-expected-punch-missing.shared";
import {
  listExceptionsForEmployeeWorkDate,
  updateExceptionEscalationFields,
} from "@/app/lib/horodateur-v1/repository";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";
import {
  choiceStopsReminders,
  interactiveChoices,
  isInteractivePunchEvent,
  type InteractiveAudience,
  type InteractiveChoice,
  type InteractivePunchEvent,
} from "@/app/lib/horodateur-premium-2027/interactive-choices.shared";
import {
  classifySmsLinkState,
  validateDeclaredClockTime,
} from "@/app/lib/horodateur-premium-2027/notification-policy.shared";

const TABLE = "horodateur_sms_action_tokens";

export function hashSmsActionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function publicHororaOrigin(): string {
  const explicit =
    process.env.HORORA_PUBLIC_APP_URL?.trim() ||
    process.env.APP_PUBLIC_BASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    "";
  if (explicit) return explicit.replace(/\/$/, "");
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "";
}

function missingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const blob = `${error.code ?? ""} ${error.message ?? ""}`.toLowerCase();
  return blob.includes("42p01") || blob.includes("pgrst205") || blob.includes("does not exist") || blob.includes("could not find");
}

export async function createSmsActionLink(options: {
  organizationId: string;
  employeeId: number;
  audience: InteractiveAudience;
  recipientRef: string;
  eventType: InteractivePunchEvent;
  workDate: string;
  scheduledLabel: string;
  ttlMinutes: number;
}): Promise<string | null> {
  const raw = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + Math.max(15, options.ttlMinutes) * 60 * 1000).toISOString();
  try {
    const supabase = createAdminSupabaseClient();
    const { error } = await supabase.from(TABLE).insert({
      token_hash: hashSmsActionToken(raw),
      organization_id: options.organizationId,
      employee_id: options.employeeId,
      audience: options.audience,
      recipient_ref: options.recipientRef,
      event_type: options.eventType,
      work_date: options.workDate,
      scheduled_label: options.scheduledLabel,
      expires_at: expiresAt,
    });
    if (error) {
      if (missingTable(error)) return null;
      return null;
    }
  } catch {
    return null;
  }
  const origin = publicHororaOrigin();
  if (!origin) return null;
  return `${origin}/horodateur/reponse/${raw}`;
}

export type SmsActionView = {
  state: "ready" | "used" | "expired" | "invalid";
  audience?: InteractiveAudience;
  eventType?: InteractivePunchEvent;
  scheduledLabel?: string;
  employeeId?: number;
  organizationId?: string;
  recipientRef?: string;
  choices?: ReturnType<typeof interactiveChoices>;
  message: string;
};

export async function readSmsAction(rawToken: string): Promise<SmsActionView> {
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(rawToken)) {
    return { state: "invalid", message: "Ce lien n'est pas valide." };
  }
  const supabase = createAdminSupabaseClient();
  const { data, error } = await supabase
    .from(TABLE)
    .select("audience, event_type, scheduled_label, employee_id, organization_id, recipient_ref, expires_at, used_at")
    .eq("token_hash", hashSmsActionToken(rawToken))
    .maybeSingle();
  if (error || !data) return { state: "invalid", message: "Ce lien n'est pas valide." };
  const linkState = classifySmsLinkState({
    usedAt: data.used_at,
    expiresAt: data.expires_at,
    now: Date.now(),
  });
  if (linkState === "used") return { state: "used", message: "Cette réponse a déjà été enregistrée." };
  if (linkState === "expired") return { state: "expired", message: "Ce lien a expiré." };
  if (!isInteractivePunchEvent(data.event_type)) {
    return { state: "invalid", message: "Ce lien n'est pas valide." };
  }
  const audience: InteractiveAudience = data.audience === "direction" ? "direction" : "employee";
  return {
    state: "ready",
    audience,
    eventType: data.event_type,
    scheduledLabel: data.scheduled_label,
    employeeId: data.employee_id,
    organizationId: data.organization_id,
    recipientRef: typeof data.recipient_ref === "string" ? data.recipient_ref : undefined,
    choices: interactiveChoices({
      audience,
      eventType: data.event_type,
      scheduledLabel: data.scheduled_label,
    }),
    message: "Choisissez une réponse. Un simple affichage ne modifie rien.",
  };
}

export async function loadSmsDeclarationLine(options: {
  organizationId: string;
  employeeId: number;
  eventType: string;
  workDate: string;
}): Promise<string | null> {
  try {
    const supabase = createAdminSupabaseClient();
    const { data, error } = await supabase
      .from(TABLE)
      .select("choice, declared_time, scheduled_label")
      .eq("organization_id", options.organizationId)
      .eq("employee_id", options.employeeId)
      .eq("event_type", options.eventType)
      .eq("work_date", options.workDate)
      .not("used_at", "is", null)
      .order("used_at", { ascending: false })
      .limit(1);
    if (error || !data?.[0] || typeof data[0].choice !== "string") return null;
    if (!choiceStopsReminders(data[0].choice as InteractiveChoice)) return null;
    const when =
      typeof data[0].declared_time === "string" && data[0].declared_time.trim()
        ? data[0].declared_time.trim()
        : String(data[0].scheduled_label ?? "");
    return smsDeclarationLine(data[0].choice, when);
  } catch {
    return null;
  }
}

export async function hasSmsReminderStop(options: {
  organizationId: string;
  employeeId: number;
  eventType: string;
  workDate: string;
}): Promise<boolean> {
  try {
    const supabase = createAdminSupabaseClient();
    const { data, error } = await supabase
      .from(TABLE)
      .select("choice")
      .eq("organization_id", options.organizationId)
      .eq("employee_id", options.employeeId)
      .eq("event_type", options.eventType)
      .eq("work_date", options.workDate)
      .not("used_at", "is", null)
      .limit(10);
    if (error || !data) return false;
    return data.some((row) => typeof row.choice === "string" && choiceStopsReminders(row.choice as InteractiveChoice));
  } catch {
    return false;
  }
}

export async function consumeSmsAction(options: {
  rawToken: string;
  choice: InteractiveChoice;
  declaredTime: string | null;
  actorUserId: string;
  employeeId: number;
  organizationId: string;
}): Promise<{ ok: true; effect: string } | { ok: false; status: number; message: string }> {
  const view = await readSmsAction(options.rawToken);
  if (view.state !== "ready" || !view.choices || !view.eventType || !view.audience) {
    const status = view.state === "used" ? 409 : view.state === "expired" ? 410 : 404;
    return { ok: false, status, message: view.message };
  }
  if (view.organizationId !== options.organizationId || view.employeeId !== options.employeeId) {
    return { ok: false, status: 403, message: "Cette action n'appartient pas à votre organisation." };
  }
  const selected = view.choices.find((item) => item.choice === options.choice);
  if (!selected) return { ok: false, status: 400, message: "Ce choix n'est pas proposé." };
  let declaredTime = options.declaredTime;
  if (options.choice === "other_time") {
    const clock = validateDeclaredClockTime(options.declaredTime);
    if (!clock.ok) return { ok: false, status: 400, message: clock.message };
    declaredTime = clock.time;
  }
  if (!selected.consumesToken) {
    return { ok: true, effect: selected.effect };
  }
  const supabase = createAdminSupabaseClient();
  const { data, error } = await supabase
    .from(TABLE)
    .update({
      used_at: new Date().toISOString(),
      choice: options.choice,
      declared_time: declaredTime,
      actor_user_id: options.actorUserId,
    })
    .eq("token_hash", hashSmsActionToken(options.rawToken))
    .is("used_at", null)
    .select("id, employee_id, work_date, event_type, scheduled_label")
    .maybeSingle();
  if (error || !data) {
    return { ok: false, status: 409, message: "Cette réponse a déjà été enregistrée." };
  }
  await attachDeclarationToExistingException({
    employeeId: data.employee_id,
    workDate: data.work_date,
    eventType: data.event_type,
    scheduledLabel: data.scheduled_label,
    choice: options.choice,
    declaredTime,
  });
  return { ok: true, effect: selected.effect };
}

async function attachDeclarationToExistingException(options: {
  employeeId: number;
  workDate: string;
  eventType: string;
  scheduledLabel: string;
  choice: InteractiveChoice;
  declaredTime: string | null;
}) {
  try {
    const exceptions = await listExceptionsForEmployeeWorkDate({
      employeeId: options.employeeId,
      workDate: options.workDate,
      statuses: ["en_attente"],
    });
    const match = exceptions.find((item) => {
      const marker = parseAutoMissingExpectedPunchMarker(item.details);
      return marker?.eventType === options.eventType;
    });
    if (!match) return;
    const when = options.declaredTime ?? options.scheduledLabel;
    const line = smsDeclarationLine(options.choice, when);
    const details = appendSmsDeclaration(match.details ?? "", line);
    await updateExceptionEscalationFields({
      exceptionId: match.id,
      details,
    });
  } catch (error) {
    console.error("[horodateur-sms-action] declaration_not_attached", {
      employeeId: options.employeeId,
      eventType: options.eventType,
      message: error instanceof Error ? error.message : "unknown",
    });
  }
}
