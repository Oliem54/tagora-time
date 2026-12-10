import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { hororaPortalRoleAllows } from "@/app/lib/auth/horora-role-model.shared";
import {
  listNotificationConfigAudit,
  listNotificationEmployees,
  listNotificationHistory,
  loadNotificationCenter,
  restoreNotificationConfig,
  saveNotificationCenter,
} from "@/app/lib/horodateur-premium-2027/notification-center.server";
import {
  coverageSummary,
  previewRecipients,
  sanitizeNotificationConfig,
  simulateNotificationScenario,
  type NotificationCenterConfig,
  type NotificationEmployeeRef,
} from "@/app/lib/horodateur-premium-2027/notification-policy.shared";

export const dynamic = "force-dynamic";

async function requireNotificationAdmin(req: NextRequest) {
  const { user, role, organizationId } = await getAuthenticatedRequestUser(req);
  if (!user) {
    return { ok: false as const, response: NextResponse.json({ error: "Non authentifié." }, { status: 401 }) };
  }
  if (role !== "admin" || !hororaPortalRoleAllows(role, "manage_configuration")) {
    return { ok: false as const, response: NextResponse.json({ error: "Accès refusé." }, { status: 403 }) };
  }
  if (!organizationId) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: "Membership organisation active requise." }, { status: 403 }),
    };
  }
  return { ok: true as const, userId: user.id, organizationId };
}

export async function GET(req: NextRequest) {
  const auth = await requireNotificationAdmin(req);
  if (!auth.ok) return auth.response;
  const [center, employees, history, audit] = await Promise.all([
    loadNotificationCenter(auth.organizationId),
    listNotificationEmployees(auth.organizationId),
    listNotificationHistory(auth.organizationId),
    listNotificationConfigAudit(auth.organizationId),
  ]);
  const refs: NotificationEmployeeRef[] = employees.map((person) => ({
    ...person,
    organizationId: auth.organizationId,
  }));
  return NextResponse.json({
    config: center.config,
    persisted: center.persisted,
    employees: refs,
    history,
    audit,
    summary: coverageSummary({ config: center.config, employees: refs.filter((person) => person.active) }),
  });
}

export async function PUT(req: NextRequest) {
  const auth = await requireNotificationAdmin(req);
  if (!auth.ok) return auth.response;
  const body = (await req.json().catch(() => null)) as { config?: NotificationCenterConfig } | null;
  if (!body?.config) {
    return NextResponse.json({ error: "Configuration manquante." }, { status: 400 });
  }
  const config = sanitizeNotificationConfig({
    ...body.config,
    organizationId: auth.organizationId,
    version: 1,
  });
  const saved = await saveNotificationCenter({
    organizationId: auth.organizationId,
    actorUserId: auth.userId,
    config,
  });
  return NextResponse.json({ config: saved, persisted: true });
}

export async function POST(req: NextRequest) {
  const auth = await requireNotificationAdmin(req);
  if (!auth.ok) return auth.response;
  const body = (await req.json().catch(() => null)) as {
    action?: "simulate" | "preview" | "restore";
    config?: NotificationCenterConfig;
    employeeId?: number;
    category?: Parameters<typeof previewRecipients>[0]["category"];
    scheduledLabel?: string;
    forgotten?: boolean;
    responseAtMinute?: number | null;
    auditId?: string;
  } | null;
  if (!body?.action) return NextResponse.json({ error: "Action manquante." }, { status: 400 });

  if (body.action === "restore") {
    if (!body.auditId) return NextResponse.json({ error: "Version manquante." }, { status: 400 });
    const restored = await restoreNotificationConfig({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      auditId: body.auditId,
    });
    if (!restored) return NextResponse.json({ error: "Version introuvable." }, { status: 404 });
    return NextResponse.json({ config: restored, persisted: true });
  }

  const config = sanitizeNotificationConfig({
    ...(body.config ?? (await loadNotificationCenter(auth.organizationId)).config),
    organizationId: auth.organizationId,
    version: 1,
  });
  const employees = await listNotificationEmployees(auth.organizationId);
  const employee = employees.find((person) => person.employeeId === body.employeeId);
  if (!employee || !body.category) {
    return NextResponse.json({ error: "Employé ou catégorie manquant." }, { status: 400 });
  }
  const ref: NotificationEmployeeRef = { ...employee, organizationId: auth.organizationId };
  if (body.action === "preview") {
    return NextResponse.json({
      preview: previewRecipients({ config, employee: ref, category: body.category }),
      sendsRealSms: false,
    });
  }
  return NextResponse.json({
    simulation: simulateNotificationScenario({
      config,
      employee: ref,
      category: body.category,
      scheduledLabel: body.scheduledLabel ?? "15:30",
      forgotten: body.forgotten !== false,
      responseAtMinute: body.responseAtMinute ?? null,
    }),
  });
}
