import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { getChauffeurIdForAuthUser } from "@/app/lib/app-alerts-dual-write.server";
import { hasUserPermission } from "@/app/lib/auth/permissions";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";
import {
  loadAuthorizedWriteCompanies,
  recordedCompaniesForUser,
} from "@/app/lib/livraisons/session-company-scope.server";
import {
  browserCompanyIsRejected,
  deliveryCompanyDenied,
  resolveAuthorizedWriteCompany,
} from "@/app/lib/livraisons/session-company-scope.shared";
import {
  localE2eRefuseExternalWrite,
  localE2eSessionRows,
} from "@/app/lib/auth/local-e2e-respond.server";

export const dynamic = "force-dynamic";

const VIEWS = new Set(["day", "upcoming", "directory", "pickups", "terrain", "open"]);
const CREATE_FIELDS = [
  "type_operation",
  "client",
  "adresse",
  "item_location",
  "date_livraison",
  "heure_prevue",
  "dossier_id",
  "chauffeur_id",
  "company_context",
  "statut",
  "commentaire_operationnel",
] as const;

function applyCompanyScope<T>(query: T, companies: string[]): T {
  if (companies.length === 0) return query;
  return (query as { in: (column: string, values: string[]) => T }).in(
    "company_context",
    companies
  );
}

export async function GET(req: NextRequest) {
  const localRows = await localE2eSessionRows(req);
  if (localRows) return localRows;
  const view = req.nextUrl.searchParams.get("view")?.trim() ?? "";
  if (!VIEWS.has(view)) {
    return NextResponse.json({ error: "Lecture refusee." }, { status: 400 });
  }
  const requestedCompany = req.nextUrl.searchParams.get("company");
  const { user, role } = await getAuthenticatedRequestUser(req);
  if (!user) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }
  const companies = recordedCompaniesForUser(user);
  if (browserCompanyIsRejected(requestedCompany, companies)) {
    return NextResponse.json({ rows: [] });
  }
  const canReadLivraisons = hasUserPermission(user, "livraisons", role);
  const canReadTerrain = hasUserPermission(user, "terrain", role);
  const canReadDossiers = hasUserPermission(user, "dossiers", role);
  const allowed =
    view === "terrain"
      ? canReadTerrain || canReadLivraisons
      : view === "directory"
        ? canReadLivraisons || canReadTerrain
        : view === "open"
          ? canReadDossiers || canReadLivraisons
          : canReadLivraisons;
  if (!allowed) {
    return NextResponse.json({ error: "Acces refuse." }, { status: 403 });
  }

  const supabase = createAdminSupabaseClient();
  const callerChauffeurId = await getChauffeurIdForAuthUser(supabase, user.id);
  const date = req.nextUrl.searchParams.get("date")?.trim() ?? "";
  const mode = req.nextUrl.searchParams.get("mode")?.trim() ?? "";
  const operation = req.nextUrl.searchParams.get("operation")?.trim() ?? "";

  if (view === "day") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json({ error: "Date invalide." }, { status: 400 });
    }
    let query = supabase.from("livraisons_planifiees").select("*").eq("date_livraison", date);
    query = mode === "ramassage"
      ? query.eq("type_operation", "ramassage_client")
      : query.or("type_operation.neq.ramassage_client,type_operation.is.null");
    const result = await applyCompanyScope(query, companies)
      .order("ordre_arret", { ascending: true })
      .order("heure_prevue", { ascending: true })
      .order("id", { ascending: true });
    if (result.error) return NextResponse.json({ error: result.error.message }, { status: 400 });
    return NextResponse.json({ rows: result.data ?? [], callerChauffeurId });
  }

  if (view === "upcoming") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json({ error: "Date invalide." }, { status: 400 });
    }
    const result = await applyCompanyScope(
      supabase.from("livraisons_planifiees").select("*").gte("date_livraison", date),
      companies
    )
      .order("ordre_arret", { ascending: true })
      .order("date_livraison", { ascending: true })
      .order("id", { ascending: true });
    if (result.error) return NextResponse.json({ error: result.error.message }, { status: 400 });
    return NextResponse.json({ rows: result.data ?? [], callerChauffeurId });
  }

  if (view === "pickups") {
    const result = await applyCompanyScope(
      supabase.from("livraisons_planifiees").select("*").eq("type_operation", "ramassage_client"),
      companies
    )
      .order("date_livraison", { ascending: true })
      .order("heure_prevue", { ascending: true });
    if (result.error) return NextResponse.json({ error: result.error.message }, { status: 400 });
    return NextResponse.json({ rows: result.data ?? [], callerChauffeurId });
  }

  if (view === "terrain") {
    const result = await applyCompanyScope(
      supabase.from("livraisons_planifiees").select("id, date_livraison, statut"),
      companies
    )
      .order("date_livraison", { ascending: false })
      .limit(400);
    if (result.error) return NextResponse.json({ error: result.error.message }, { status: 400 });
    return NextResponse.json({ rows: result.data ?? [], callerChauffeurId });
  }

  if (view === "open") {
    if (operation !== "livraison_client" && operation !== "ramassage_client") {
      return NextResponse.json({ error: "Lecture refusee." }, { status: 400 });
    }
    const result = await applyCompanyScope(
      supabase
        .from("livraisons_planifiees")
        .select("id, client, date_livraison, heure_prevue, vehicule, km_depart, km_arrivee, type_operation, statut")
        .eq("type_operation", operation)
        .in("statut", ["planifiee", "en_cours"]),
      companies
    )
      .order("date_livraison", { ascending: false })
      .order("heure_prevue", { ascending: false });
    if (result.error) return NextResponse.json({ error: result.error.message }, { status: 400 });
    return NextResponse.json({ rows: result.data ?? [], callerChauffeurId });
  }

  const result = await applyCompanyScope(
    supabase.from("livraisons_planifiees").select("*"),
    companies
  ).order("id", { ascending: false });
  if (result.error) return NextResponse.json({ error: result.error.message }, { status: 400 });
  return NextResponse.json({ rows: result.data ?? [] });
}

export async function POST(req: NextRequest) {
  const blocked = localE2eRefuseExternalWrite(req);
  if (blocked) return blocked;
  const { user, role, organizationId } = await getAuthenticatedRequestUser(req);
  if (!user) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }
  if (role !== "direction" && role !== "admin") {
    return NextResponse.json({ error: "Acces refuse." }, { status: 403 });
  }
  if (!hasUserPermission(user, "livraisons", role)) {
    return NextResponse.json({ error: "Acces refuse." }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = body.action === "update" ? "update" : body.action === "create" ? "create" : "";
  const companies = await loadAuthorizedWriteCompanies(user, organizationId);
  const supabase = createAdminSupabaseClient();

  if (action === "update") {
    const id = Number(body.id);
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
    }
    const existing = await supabase
      .from("livraisons_planifiees")
      .select("company_context")
      .eq("id", id)
      .maybeSingle<{ company_context: string | null }>();
    if (existing.error || !existing.data || deliveryCompanyDenied(existing.data.company_context, companies)) {
      return NextResponse.json({ error: "Ramassage introuvable." }, { status: 404 });
    }
    const patch: Record<string, unknown> = {};
    if (typeof body.statut === "string") patch.statut = body.statut;
    if (typeof body.date_livraison === "string") patch.date_livraison = body.date_livraison;
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "Aucun champ valide." }, { status: 400 });
    }
    const updated = await supabase.from("livraisons_planifiees").update(patch).eq("id", id);
    if (updated.error) return NextResponse.json({ error: updated.error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === "create") {
    const companyDecision = resolveAuthorizedWriteCompany(
      companies,
      typeof body.company_context === "string" ? body.company_context : ""
    );
    if (!companyDecision.ok) {
      return NextResponse.json({ error: companyDecision.error }, { status: companyDecision.status });
    }
    const payload: Record<string, unknown> = { type_operation: "ramassage_client" };
    for (const key of CREATE_FIELDS) {
      if (body[key] !== undefined) payload[key] = body[key];
    }
    payload.company_context = companyDecision.company;
    const inserted = await supabase
      .from("livraisons_planifiees")
      .insert([payload])
      .select("id")
      .maybeSingle<{ id: number }>();
    if (inserted.error || !inserted.data) {
      return NextResponse.json({ error: inserted.error?.message ?? "Creation impossible." }, { status: 400 });
    }
    return NextResponse.json({ id: inserted.data.id });
  }

  return NextResponse.json({ error: "Action refusee." }, { status: 400 });
}
