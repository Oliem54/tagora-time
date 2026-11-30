import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { hasAdminFinanceAccess } from "@/app/lib/auth/admin-finance";
import {
  HORORA_LOCAL_E2E_PERSONA_COOKIE,
  localE2eIdentityFromRequest,
  type LocalE2eIdentity,
} from "@/app/lib/auth/horora-local-e2e-persona.shared";
import { hasUserPermission } from "@/app/lib/auth/permissions";
import {
  localE2eAddProof,
  localE2eArchiveItems,
  localE2eBookGrant,
  localE2eCalculations,
  localE2eChauffeurOptions,
  localE2eDayRows,
  localE2eFindStop,
  localE2eMarkEnRoute,
  localE2eOperationalObjective,
  localE2ePatchStop,
  localE2eProofById,
  localE2eProofsFor,
  localE2eVisibleCalculations,
  type LocalE2eProof,
} from "@/app/lib/auth/local-e2e-disposable.shared";
import { recordedCompaniesForUser } from "@/app/lib/livraisons/session-company-scope.server";
import { browserCompanyIsRejected } from "@/app/lib/livraisons/session-company-scope.shared";
import { todayIsoLocal, type CommissionsSummary } from "@/app/lib/commissions/commissions.shared";
import { EMPLOYEE_PROFILE_NOT_LINKED_MESSAGE } from "@/app/lib/commissions/sales-book-grants.server";

function identityFrom(req: NextRequest): LocalE2eIdentity | null {
  return localE2eIdentityFromRequest({
    hostname: req.nextUrl.hostname,
    cookie: req.cookies.get(HORORA_LOCAL_E2E_PERSONA_COOKIE)?.value,
  });
}

function proofJson(proof: LocalE2eProof) {
  return {
    id: proof.id,
    module_source: proof.module_source,
    source_id: proof.source_id,
    type_preuve: proof.type_preuve,
    categorie: proof.categorie,
    nom: proof.nom,
    date_heure: proof.date_heure,
    cree_par: proof.cree_par,
    url_fichier: `/api/operation-proofs/file?proofId=${proof.id}`,
    mime_type: proof.mime_type,
    taille: proof.taille,
    commentaire: proof.commentaire,
    statut: proof.statut,
  };
}

export function localE2eRefuseExternalWrite(req: NextRequest) {
  if (!identityFrom(req)) return null;
  return NextResponse.json(
    { error: "Ecriture externe refusee pour l exercice isole." },
    { status: 409 }
  );
}

export async function localE2eCommissionSummary(req: NextRequest) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user || (auth.role !== "direction" && auth.role !== "admin")) {
    return NextResponse.json({ error: "Acces reserve a la direction/admin." }, { status: 403 });
  }
  if (!hasUserPermission(auth.user, "commissions", auth.role)) {
    return NextResponse.json({ error: "Permission commissions requise." }, { status: 403 });
  }
  const todayIso = todayIsoLocal();
  const visible = localE2eVisibleCalculations(recordedCompaniesForUser(auth.user), todayIso);
  if (hasAdminFinanceAccess(auth.user, auth.role)) {
    const summary: CommissionsSummary = {
      activeObjectives: visible.filter(
        (item) =>
          item.objective.computed_status === "active" ||
          item.objective.computed_status === "partially_achieved"
      ).length,
      achievedObjectives: visible.filter((item) => item.objective.computed_status === "achieved")
        .length,
      behindObjectives: visible.filter((item) => item.objective.computed_status === "behind")
        .length,
      estimatedCommissions: visible
        .filter((item) => item.entry.status === "estimated")
        .reduce((sum, item) => sum + item.entry.calculated_amount, 0),
      pendingValidationCommissions: visible
        .filter((item) => item.entry.status === "pending_validation")
        .reduce((sum, item) => sum + item.entry.calculated_amount, 0),
      paidCommissions: visible
        .filter((item) => item.entry.status === "paid")
        .reduce((sum, item) => sum + item.entry.calculated_amount, 0),
    };
    return NextResponse.json({ summary, todayIso });
  }
  return NextResponse.json({
    summary: {
      activeObjectives: visible.filter(
        (item) => item.objective.status === "active" || item.objective.status === "partially_achieved"
      ).length,
      achievedObjectives: visible.filter((item) => item.objective.status === "achieved").length,
      behindObjectives: visible.filter((item) => item.objective.status === "behind").length,
      pendingValidationEntries: visible.reduce(
        (sum, item) => sum + item.objective.entries_pending_validation,
        0
      ),
      paidEntries: 0,
      totalEntries: visible.length,
    },
    todayIso,
  });
}

export async function localE2eCommissionObjectives(req: NextRequest) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user || !hasUserPermission(auth.user, "commissions", auth.role)) {
    return NextResponse.json({ error: "Permission commissions requise." }, { status: 403 });
  }
  const todayIso = todayIsoLocal();
  const visible = localE2eVisibleCalculations(recordedCompaniesForUser(auth.user), todayIso);
  if (hasAdminFinanceAccess(auth.user, auth.role)) {
    return NextResponse.json({
      objectives: visible.map((item) => item.objective),
      todayIso,
    });
  }
  return NextResponse.json({
    objectives: visible.map((item) => localE2eOperationalObjective(item.objective)),
    todayIso,
  });
}

export async function localE2eCommissionEntries(req: NextRequest) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user || !hasAdminFinanceAccess(auth.user, auth.role)) {
    return NextResponse.json(
      { error: "Acces reserve a l administration finance." },
      { status: 403 }
    );
  }
  const visible = localE2eVisibleCalculations(recordedCompaniesForUser(auth.user));
  return NextResponse.json({ entries: visible.map((item) => item.entry) });
}

export async function localE2eSalesBooks(req: NextRequest) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user || (auth.role !== "direction" && auth.role !== "admin")) {
    return NextResponse.json({ error: "Acces reserve a la direction/admin." }, { status: 403 });
  }
  if (!hasUserPermission(auth.user, "commissions", auth.role)) {
    return NextResponse.json({ error: "Permission commissions requise." }, { status: 403 });
  }
  const companies = recordedCompaniesForUser(auth.user);
  const books = localE2eChauffeurOptions(companies)
    .filter((item) => localE2eBookGrant(identity, item.id))
    .map((item) => ({
      chauffeur_id: item.id,
      chauffeur_label: item.label,
      chauffeur_nom: item.label,
      chauffeur_courriel: `${item.label.toLowerCase().replace(/\s+/g, ".")}@horora.invalid`,
      objectives: localE2eCalculations()
        .filter((row) => row.objective.chauffeur_id === item.id)
        .map((row) => localE2eOperationalObjective(row.objective)),
    }));
  return NextResponse.json({
    books,
    granted_chauffeur_ids: books.map((book) => book.chauffeur_id),
  });
}

export async function localE2eSalesBookDetail(req: NextRequest, chauffeurId: number) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user || !hasUserPermission(auth.user, "commissions", auth.role)) {
    return NextResponse.json({ error: "Permission commissions requise." }, { status: 403 });
  }
  if (!localE2eBookGrant(identity, chauffeurId)) {
    return NextResponse.json(
      { error: "Acces non autorise a ce livre de ventes." },
      { status: 403 }
    );
  }
  const companies = recordedCompaniesForUser(auth.user);
  const profile = localE2eChauffeurOptions(companies).find((item) => item.id === chauffeurId);
  if (!profile) {
    return NextResponse.json({ error: "Acces non autorise a ce livre de ventes." }, { status: 403 });
  }
  return NextResponse.json({
    chauffeur_id: chauffeurId,
    chauffeur_label: profile.label,
    chauffeur_nom: profile.label,
    chauffeur_courriel: null,
    objectives: localE2eCalculations()
      .filter((row) => row.objective.chauffeur_id === chauffeurId)
      .map((row) => localE2eOperationalObjective(row.objective)),
  });
}

export async function localE2eEmployeeBook(req: NextRequest) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }
  if (auth.role !== "employe") {
    return NextResponse.json({ error: "Acces reserve aux employes." }, { status: 403 });
  }
  if (!identity.chauffeurId) {
    return NextResponse.json({ error: EMPLOYEE_PROFILE_NOT_LINKED_MESSAGE }, { status: 404 });
  }
  const objectives = localE2eCalculations()
    .filter((row) => row.objective.chauffeur_id === identity.chauffeurId)
    .map((row) => row.objective);
  return NextResponse.json({
    chauffeur_id: identity.chauffeurId,
    objectives,
    read_only: true,
  });
}

export async function localE2eChauffeurs(req: NextRequest) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user || !hasAdminFinanceAccess(auth.user, auth.role)) {
    return NextResponse.json({ error: "Acces refuse." }, { status: 403 });
  }
  return NextResponse.json({
    chauffeurs: localE2eChauffeurOptions(recordedCompaniesForUser(auth.user)).map((item) => ({
      id: item.id,
      label: item.label,
    })),
  });
}

export async function localE2eSessionRows(req: NextRequest) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const view = req.nextUrl.searchParams.get("view")?.trim() ?? "";
  const date = req.nextUrl.searchParams.get("date")?.trim() ?? "";
  const mode = req.nextUrl.searchParams.get("mode")?.trim() ?? "";
  if (!["day", "upcoming", "directory", "pickups", "terrain", "open"].includes(view)) {
    return NextResponse.json({ error: "Lecture refusee." }, { status: 400 });
  }
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }
  const companies = recordedCompaniesForUser(auth.user);
  if (browserCompanyIsRejected(req.nextUrl.searchParams.get("company"), companies)) {
    return NextResponse.json({ rows: [] });
  }
  const allowed = hasUserPermission(auth.user, "livraisons", auth.role);
  if (!allowed) {
    return NextResponse.json({ error: "Acces refuse." }, { status: 403 });
  }
  if (view !== "day") {
    return NextResponse.json({ rows: [] });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Date invalide." }, { status: 400 });
  }
  return NextResponse.json({
    rows: localE2eDayRows({
      date,
      mode,
      companies,
    }),
  });
}

export async function localE2ePatchLivraison(req: NextRequest, id: number) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user) {
    return NextResponse.json({ error: { message: "Authentification requise." } }, { status: 401 });
  }
  if (!hasUserPermission(auth.user, "livraisons", auth.role)) {
    return NextResponse.json({ error: { message: "Acces refuse." } }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const updated = localE2ePatchStop(id, recordedCompaniesForUser(auth.user), body);
  if (!updated) {
    return NextResponse.json({ error: { message: "Livraison introuvable." } }, { status: 404 });
  }
  return NextResponse.json({ success: true, updated_row: updated });
}

export async function localE2eGeocode(req: NextRequest, id: number) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user || !hasUserPermission(auth.user, "livraisons", auth.role)) {
    return NextResponse.json({ error: { message: "Acces refuse." } }, { status: 403 });
  }
  if (auth.role !== "direction" && auth.role !== "admin") {
    return NextResponse.json(
      { error: { message: "Action reservee a la direction/admin." } },
      { status: 403 }
    );
  }
  const body = (await req.json().catch(() => ({}))) as { latitude?: unknown; longitude?: unknown };
  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return NextResponse.json(
      { error: { message: "Latitude/longitude invalides." } },
      { status: 400 }
    );
  }
  const updated = localE2ePatchStop(id, recordedCompaniesForUser(auth.user), {
    latitude,
    longitude,
  });
  if (!updated) {
    return NextResponse.json({ error: { message: "Livraison introuvable." } }, { status: 404 });
  }
  return NextResponse.json({ success: true, data: updated });
}

export async function localE2eEnRoute(req: NextRequest, id: number) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user || !hasUserPermission(auth.user, "livraisons", auth.role)) {
    return NextResponse.json({ error: "Acces refuse." }, { status: 403 });
  }
  const stop = localE2eFindStop(id, recordedCompaniesForUser(auth.user));
  if (!stop) {
    return NextResponse.json({ error: "Livraison introuvable." }, { status: 404 });
  }
  if (auth.role === "employe" && stop.chauffeur_id !== identity.chauffeurId) {
    return NextResponse.json({ error: "Acces refuse." }, { status: 403 });
  }
  const marked = localE2eMarkEnRoute(id, recordedCompaniesForUser(auth.user));
  if (!marked || "error" in marked) {
    return NextResponse.json({ error: "Statut incompatible." }, { status: 409 });
  }
  return NextResponse.json({
    success: true,
    updated_row: marked.stop,
    trackingUrl: null,
    sms: { sent: false, skipped: "fixture" },
    email: { sent: false, skipped: "fixture" },
  });
}

export async function localE2eProofs(req: NextRequest) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }
  if (!hasUserPermission(auth.user, "livraisons", auth.role)) {
    return NextResponse.json({ error: "Acces refuse." }, { status: 403 });
  }
  const companies = recordedCompaniesForUser(auth.user);
  const proofId = req.nextUrl.searchParams.get("proofId");
  if (proofId) {
    const proof = localE2eProofById(proofId, companies);
    if (!proof) {
      return NextResponse.json({ error: "Preuve introuvable." }, { status: 404 });
    }
    return new NextResponse(Buffer.from(proof.bytes), {
      status: 200,
      headers: {
        "content-type": proof.mime_type,
        "content-disposition": `inline; filename="${proof.nom}"`,
        "cache-control": "private, no-store",
      },
    });
  }
  const sourceId = req.nextUrl.searchParams.get("sourceId") ?? "";
  const proofs = localE2eProofsFor(sourceId, companies);
  if (!proofs) {
    return NextResponse.json({ error: "Preuve introuvable." }, { status: 404 });
  }
  return NextResponse.json({ proofs: proofs.map(proofJson) });
}

export async function localE2eProofUpload(req: NextRequest) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user || !hasUserPermission(auth.user, "livraisons", auth.role)) {
    return NextResponse.json({ error: "Acces refuse." }, { status: 403 });
  }
  const form = await req.formData();
  const sourceId = String(form.get("sourceId") ?? "");
  const file = form.get("file");
  const typePreuve = String(form.get("typePreuve") ?? "document");
  const bytes =
    file instanceof File ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array();
  const proof = localE2eAddProof({
    sourceId,
    companies: recordedCompaniesForUser(auth.user),
    typePreuve,
    categorie: String(form.get("categorie") ?? ""),
    nom: file instanceof File ? file.name : "preuve-fictive",
    mimeType: file instanceof File ? file.type || "application/octet-stream" : "text/plain",
    commentaire: String(form.get("commentaire") ?? ""),
    bytes,
    createdBy: identity.displayName,
  });
  if (!proof) {
    return NextResponse.json({ error: "Livraison introuvable." }, { status: 404 });
  }
  return NextResponse.json({ ok: true, proof: proofJson(proof) });
}

export async function localE2eArchives(req: NextRequest) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user || (auth.role !== "direction" && auth.role !== "admin")) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!hasUserPermission(auth.user, "livraisons", auth.role)) {
    return NextResponse.json({ error: "Acces refuse." }, { status: 403 });
  }
  const items = localE2eArchiveItems(recordedCompaniesForUser(auth.user));
  return NextResponse.json({
    items,
    total: items.length,
    page: 1,
    limit: 25,
    serverFiltersApplied: {},
  });
}

async function archiveActor(req: NextRequest) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user || (auth.role !== "direction" && auth.role !== "admin")) {
    return { response: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  }
  if (!hasUserPermission(auth.user, "livraisons", auth.role)) {
    return { response: NextResponse.json({ error: "Acces refuse." }, { status: 403 }) };
  }
  return { identity, user: auth.user };
}

export async function localE2eArchiveDetail(req: NextRequest, id: number) {
  const actor = await archiveActor(req);
  if (!actor) return null;
  if ("response" in actor) return actor.response;
  const item = localE2eArchiveItems(recordedCompaniesForUser(actor.user)).find(
    (entry) => entry.id === id
  );
  if (!item) {
    return NextResponse.json({ error: "Dossier introuvable." }, { status: 404 });
  }
  const proofs = (localE2eProofsFor(String(id), recordedCompaniesForUser(actor.user)) ?? []).map(
    proofJson
  );
  return NextResponse.json({
    ...item,
    realDate: item.plannedDate,
    departureTime: "",
    arrivalTime: "",
    kmDepart: "",
    kmArrivee: "",
    internalNotes: "Archive fictive en memoire.",
    driverNotes: "",
    history: "Statut livre conserve pour l exercice isole.",
    dossierLabel: "",
    proofs,
  });
}

export async function localE2eArchiveAudit(req: NextRequest, id: number) {
  const actor = await archiveActor(req);
  if (!actor) return null;
  if ("response" in actor) return actor.response;
  const item = localE2eArchiveItems(recordedCompaniesForUser(actor.user)).find(
    (entry) => entry.id === id
  );
  if (!item) {
    return NextResponse.json({ error: "Dossier introuvable." }, { status: 404 });
  }
  return NextResponse.json({
    items: [
      {
        id: 1,
        action: "consultation_fixture",
        user_email: actor.identity.email,
        document_name: null,
        created_at: "2026-11-28T18:00:00.000Z",
      },
    ],
  });
}

export async function localE2eArchiveZip(req: NextRequest, id: number) {
  const identity = identityFrom(req);
  if (!identity) return null;
  const auth = await getAuthenticatedRequestUser(req);
  if (!auth.user || (auth.role !== "direction" && auth.role !== "admin")) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const stop = localE2eFindStop(id, recordedCompaniesForUser(auth.user));
  if (!stop) {
    return NextResponse.json({ error: "Dossier introuvable." }, { status: 404 });
  }
  const proofs = localE2eProofsFor(String(id), recordedCompaniesForUser(auth.user)) ?? [];
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  zip.file(
    "livraison-fictive.txt",
    `Client fictif ${stop.client}\nStatut ${stop.statut}\n`
  );
  proofs.forEach((proof, index) => {
    zip.file(`${index + 1}-${proof.nom}`, proof.bytes);
  });
  const bytes = await zip.generateAsync({ type: "uint8array" });
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="archive-fictive-${id}.zip"`,
      "cache-control": "private, no-store",
    },
  });
}
