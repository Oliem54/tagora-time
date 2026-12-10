import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { hororaPortalRoleAllows } from "@/app/lib/auth/horora-role-model.shared";
import { INTERACTIVE_CHOICES, type InteractiveChoice } from "@/app/lib/horodateur-premium-2027/interactive-choices.shared";
import { loadNotificationCenter } from "@/app/lib/horodateur-premium-2027/notification-center.server";
import { directionActorMayAnswer } from "@/app/lib/horodateur-premium-2027/notification-policy.shared";
import { consumeSmsAction, readSmsAction } from "@/app/lib/horodateur-premium-2027/sms-action.server";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ token: string }> };

export async function GET(_req: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  const view = await readSmsAction(decodeURIComponent(token));
  return NextResponse.json({
    state: view.state,
    message: view.message,
    audience: view.audience ?? null,
    eventType: view.eventType ?? null,
    scheduledLabel: view.scheduledLabel ?? null,
    choices: view.choices ?? [],
  });
}

export async function POST(req: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  const rawToken = decodeURIComponent(token);
  const view = await readSmsAction(rawToken);
  if (view.state !== "ready" || !view.organizationId || !view.employeeId || !view.audience) {
    const status = view.state === "used" ? 409 : view.state === "expired" ? 410 : 404;
    return NextResponse.json({ error: view.message }, { status });
  }

  const { user, role, organizationId } = await getAuthenticatedRequestUser(req);
  if (!user || !organizationId) {
    return NextResponse.json(
      { error: "Connectez-vous avec votre compte HORORA pour répondre." },
      { status: 401 }
    );
  }
  if (organizationId !== view.organizationId) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as {
    choice?: InteractiveChoice;
    declaredTime?: string | null;
  } | null;
  if (!body?.choice || !(INTERACTIVE_CHOICES as readonly string[]).includes(body.choice)) {
    return NextResponse.json({ error: "Choix invalide." }, { status: 400 });
  }

  let employeeId = view.employeeId;
  if (view.audience === "employee") {
    const supabase = createAdminSupabaseClient();
    const { data } = await supabase
      .from("chauffeurs")
      .select("id")
      .eq("auth_user_id", user.id)
      .eq("organization_id", organizationId)
      .eq("actif", true)
      .maybeSingle();
    if (!data || data.id !== view.employeeId) {
      return NextResponse.json({ error: "Ce lien ne correspond pas à votre fiche." }, { status: 403 });
    }
    employeeId = data.id;
  } else if (!hororaPortalRoleAllows(role, "approve_anomalies") && !hororaPortalRoleAllows(role, "correct_time")) {
    return NextResponse.json(
      { error: "Recevoir une alerte ne donne pas le droit de la traiter." },
      { status: 403 }
    );
  } else {
    const supabase = createAdminSupabaseClient();
    const { data } = await supabase
      .from("chauffeurs")
      .select("id")
      .eq("auth_user_id", user.id)
      .eq("organization_id", organizationId)
      .eq("actif", true)
      .maybeSingle();
    const loaded = await loadNotificationCenter(organizationId);
    const recipient = loaded.config.recipients.find((item) => item.id === view.recipientRef);
    if (
      !directionActorMayAnswer({
        actorEmployeeId: data?.id ?? null,
        recipientEmployeeId: recipient?.employeeId ?? null,
      })
    ) {
      return NextResponse.json(
        { error: "Ce lien est destiné à un autre responsable." },
        { status: 403 }
      );
    }
  }

  const result = await consumeSmsAction({
    rawToken,
    choice: body.choice,
    declaredTime: body.declaredTime?.trim() || null,
    actorUserId: user.id,
    employeeId,
    organizationId,
  });
  if (!result.ok) return NextResponse.json({ error: result.message }, { status: result.status });

  if (result.effect === "redirect_to_existing_punch") {
    return NextResponse.json({
      ok: true,
      effect: result.effect,
      href: "/employe/horodateur",
      message: "Le pointage réel se fait dans HORORA, avec l'heure du serveur et les contrôles habituels.",
    });
  }
  return NextResponse.json({
    ok: true,
    effect: result.effect,
    message:
      "Déclaration enregistrée. Elle reste distincte d'un pointage physique et n'est pas approuvée automatiquement.",
  });
}
