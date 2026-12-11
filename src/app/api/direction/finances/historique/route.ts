import { NextRequest, NextResponse } from "next/server";
import { requireCommissionsAccess } from "@/app/api/direction/commissions/_lib";
import { loadAuthorizedWriteCompanies } from "@/app/lib/livraisons/session-company-scope.server";

export const dynamic = "force-dynamic";

const SHOWN_FIELDS = [
  "company_context",
  "status",
  "amount",
  "label",
  "kind",
  "sales_count",
  "rule_type",
  "target_type",
] as const;

function shownFields(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const picked: Record<string, unknown> = {};
  for (const field of SHOWN_FIELDS) {
    if (row[field] !== undefined && row[field] !== null && row[field] !== "") {
      picked[field] = row[field];
    }
  }
  return picked;
}

export async function GET(req: NextRequest) {
  const auth = await requireCommissionsAccess(req);
  if (!auth.ok) return auth.response;
  if (auth.role !== "direction" && auth.role !== "admin") {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }

  const companies = await loadAuthorizedWriteCompanies(auth.user, auth.organizationId);
  const listed = await auth.supabase.rpc("horora_list_finance_change_events", {
    p_actor: auth.user.id,
    p_organization_id: auth.organizationId,
    p_company_codes: companies,
  });

  if (listed.error) {
    const missing = /horora_list_finance_change_events|PGRST202|42883|schema cache/i.test(
      listed.error.message
    );
    if (missing) {
      return NextResponse.json({ available: false, events: [] });
    }
    return NextResponse.json({ error: "Historique indisponible." }, { status: 400 });
  }

  const events = (Array.isArray(listed.data) ? listed.data : []).map((row) => {
    const record = row as Record<string, unknown>;
    return {
      id: String(record.id ?? ""),
      recordedAt: typeof record.recorded_at === "string" ? record.recorded_at : null,
      companyContext: typeof record.company_context === "string" ? record.company_context : null,
      entityTable: typeof record.entity_table === "string" ? record.entity_table : "",
      entityId: typeof record.entity_id === "string" ? record.entity_id : "",
      action: typeof record.action === "string" ? record.action : "",
      actorName: typeof record.actor_name === "string" ? record.actor_name : null,
      before: shownFields(record.before_row),
      after: shownFields(record.after_row),
    };
  });

  return NextResponse.json({ available: true, events });
}
