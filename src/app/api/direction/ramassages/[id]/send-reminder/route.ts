import { NextRequest, NextResponse } from "next/server";
import { parseClientContact, requireDirectionOrAdmin } from "@/app/api/direction/ramassages/_lib";
import { recordedCompaniesForUser } from "@/app/lib/livraisons/session-company-scope.server";
import { deliveryCompanyDenied } from "@/app/lib/livraisons/session-company-scope.shared";

function normalizePhone(value: string) {
  return value.replace(/\s+/g, "").trim();
}

async function sendEmailReminder(to: string, subject: string, text: string) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.DIRECTION_ALERT_FROM_EMAIL ?? "Tagora <noreply@tagora.local>";
  if (!apiKey) return { sent: false, skipped: true, reason: "email_not_configured" };

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to: [to], subject, text }),
  });
  if (!response.ok) {
    const body = await response.text();
    return { sent: false, skipped: false, reason: `email_failed:${body}` };
  }
  return { sent: true, skipped: false, reason: null };
}

async function sendSmsReminder(to: string, body: string) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_FROM_NUMBER;
  if (!accountSid || !authToken || !fromNumber) {
    return { sent: false, skipped: true, reason: "sms_not_configured" };
  }
  const payload = new URLSearchParams({
    To: normalizePhone(to),
    From: fromNumber,
    Body: body,
  });
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: payload,
  });
  if (!response.ok) {
    const text = await response.text();
    return { sent: false, skipped: false, reason: `sms_failed:${text}` };
  }
  return { sent: true, skipped: false, reason: null };
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireDirectionOrAdmin(req);
    if (!auth.ok) return auth.response;
    const { supabase, user } = auth;

    const { id } = await params;
    const pickupId = Number(id);
    if (!Number.isFinite(pickupId) || pickupId <= 0) {
      return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
    }

    const { data: pickup, error } = await supabase
      .from("livraisons_planifiees")
      .select("*")
      .eq("id", pickupId)
      .eq("type_operation", "ramassage_client")
      .maybeSingle<Record<string, unknown>>();
    if (error || !pickup || deliveryCompanyDenied(String(pickup.company_context ?? ""), recordedCompaniesForUser(user))) {
      return NextResponse.json({ error: "Ramassage introuvable." }, { status: 404 });
    }

    const body = (await req.json().catch(() => ({}))) as { message?: string };
    const reminderText =
      body.message?.trim() ||
      `Bonjour, nous vous rappelons votre ramassage prevu le ${String(pickup.date_livraison || "-")}. Merci de confirmer votre disponibilite.`;

    const contact = parseClientContact(pickup);
    const subject = `Relance ramassage ${String(pickup.numero_commande || pickup.id || "")}`.trim();

    const emailResult = contact.email
      ? await sendEmailReminder(contact.email, subject, reminderText)
      : { sent: false, skipped: true, reason: "email_missing" };
    const smsResult = contact.phone
      ? await sendSmsReminder(contact.phone, reminderText)
      : { sent: false, skipped: true, reason: "phone_missing" };

    const existingCommentaire =
      typeof pickup.commentaire_operationnel === "string" ? pickup.commentaire_operationnel : "";
    const stamp = new Date().toISOString();
    const noteLine = `[${stamp}] Relance client par ${user.email ?? user.id} | email=${emailResult.sent ? "ok" : emailResult.reason} | sms=${smsResult.sent ? "ok" : smsResult.reason}`;
    const commentaire_operationnel = existingCommentaire
      ? `${existingCommentaire}\n${noteLine}`
      : noteLine;
    await supabase
      .from("livraisons_planifiees")
      .update({ commentaire_operationnel })
      .eq("id", pickupId);

    return NextResponse.json({ success: true, emailResult, smsResult });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur relance." },
      { status: 500 }
    );
  }
}
