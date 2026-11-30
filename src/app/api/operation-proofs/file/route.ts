import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { hasUserPermission } from "@/app/lib/auth/permissions";
import { extractStoragePathFromProofUrl } from "@/app/lib/operation-proof-documents.shared";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";
import { recordedCompaniesForUser } from "@/app/lib/livraisons/session-company-scope.server";
import { deliveryCompanyDenied } from "@/app/lib/livraisons/session-company-scope.shared";
import { localE2eProofs, localE2eProofUpload } from "@/app/lib/auth/local-e2e-respond.server";

export const dynamic = "force-dynamic";

const BUCKET = "photos-dossiers";
const MAX_BYTES = 15 * 1024 * 1024;
const DELIVERY_MODULES = new Set(["livraison", "ramassage"]);
const OTHER_MODULES = new Set([
  "dossier",
  "service_case",
  "helpdesk_ticket",
  "delivery_incident",
]);

function safeFileName(name: string) {
  const base = name.split(/[/\\]/).pop() ?? "preuve";
  return base.replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 80) || "preuve";
}

function moduleAllowed(moduleSource: string) {
  return DELIVERY_MODULES.has(moduleSource) || OTHER_MODULES.has(moduleSource);
}

function canUseModule(
  user: NonNullable<Awaited<ReturnType<typeof getAuthenticatedRequestUser>>["user"]>,
  moduleSource: string
) {
  if (DELIVERY_MODULES.has(moduleSource)) {
    return hasUserPermission(user, "livraisons");
  }
  return (
    hasUserPermission(user, "documents")
    || hasUserPermission(user, "terrain")
    || hasUserPermission(user, "livraisons")
    || hasUserPermission(user, "dossiers")
  );
}

async function deliveryDenied(
  supabase: ReturnType<typeof createAdminSupabaseClient>,
  moduleSource: string,
  sourceId: string,
  companies: string[]
) {
  if (!DELIVERY_MODULES.has(moduleSource)) return false;
  if (!/^[0-9]+$/.test(sourceId)) return true;
  const delivery = await supabase
    .from("livraisons_planifiees")
    .select("company_context")
    .eq("id", Number(sourceId))
    .maybeSingle<{ company_context: string | null }>();
  if (delivery.error || !delivery.data) return true;
  return deliveryCompanyDenied(delivery.data.company_context, companies);
}

function clientProofUrl(id: string, storedUrl: string) {
  if (!storedUrl.trim()) return "";
  return `/api/operation-proofs/file?proofId=${encodeURIComponent(id)}`;
}

export async function GET(req: NextRequest) {
  const local = await localE2eProofs(req);
  if (local) return local;
  const proofId = req.nextUrl.searchParams.get("proofId")?.trim() ?? "";
  const moduleSource = req.nextUrl.searchParams.get("moduleSource")?.trim() ?? "";
  const sourceId = req.nextUrl.searchParams.get("sourceId")?.trim() ?? "";
  const { user } = await getAuthenticatedRequestUser(req);
  if (!user) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }
  const supabase = createAdminSupabaseClient();
  const companies = recordedCompaniesForUser(user);

  if (proofId) {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(proofId)) {
      return NextResponse.json({ error: "Preuve introuvable." }, { status: 404 });
    }
    const proof = await supabase
      .from("operation_proofs")
      .select("id, module_source, source_id, url_fichier, mime_type, nom")
      .eq("id", proofId)
      .maybeSingle<{
        id: string;
        module_source: string;
        source_id: string;
        url_fichier: string;
        mime_type: string | null;
        nom: string;
      }>();
    if (proof.error || !proof.data || !moduleAllowed(proof.data.module_source)) {
      return NextResponse.json({ error: "Preuve introuvable." }, { status: 404 });
    }
    if (!canUseModule(user, proof.data.module_source)) {
      return NextResponse.json({ error: "Acces refuse." }, { status: 403 });
    }
    if (await deliveryDenied(supabase, proof.data.module_source, proof.data.source_id, companies)) {
      return NextResponse.json({ error: "Preuve introuvable." }, { status: 404 });
    }
    const storagePath = extractStoragePathFromProofUrl(proof.data.url_fichier || "", BUCKET);
    if (!storagePath) {
      return NextResponse.json({ error: "Fichier introuvable." }, { status: 404 });
    }
    const downloaded = await supabase.storage.from(BUCKET).download(storagePath);
    if (downloaded.error || !downloaded.data) {
      return NextResponse.json({ error: "Fichier introuvable." }, { status: 404 });
    }
    const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "content-type": proof.data.mime_type || "application/octet-stream",
        "content-disposition": `inline; filename="${safeFileName(proof.data.nom || "preuve")}"`,
        "cache-control": "private, no-store",
      },
    });
  }

  if (!moduleAllowed(moduleSource) || !/^[A-Za-z0-9_-]{1,64}$/.test(sourceId)) {
    return NextResponse.json({ error: "Preuve introuvable." }, { status: 404 });
  }
  if (!canUseModule(user, moduleSource)) {
    return NextResponse.json({ error: "Acces refuse." }, { status: 403 });
  }
  if (await deliveryDenied(supabase, moduleSource, sourceId, companies)) {
    return NextResponse.json({ error: "Preuve introuvable." }, { status: 404 });
  }
  const proofs = await supabase
    .from("operation_proofs")
    .select("id, module_source, source_id, type_preuve, categorie, nom, date_heure, cree_par, url_fichier, mime_type, taille, commentaire, statut")
    .eq("module_source", moduleSource)
    .eq("source_id", sourceId)
    .order("date_heure", { ascending: false });
  if (proofs.error) {
    return NextResponse.json({ error: proofs.error.message }, { status: 400 });
  }
  const rows = (proofs.data ?? []).map((row) => ({
    ...row,
    url_fichier: clientProofUrl(String(row.id), String(row.url_fichier ?? "")),
  }));
  return NextResponse.json({ proofs: rows });
}

export async function POST(req: NextRequest) {
  const local = await localE2eProofUpload(req);
  if (local) return local;
  const { user } = await getAuthenticatedRequestUser(req);
  if (!user) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }
  const form = await req.formData();
  const moduleSource = String(form.get("moduleSource") ?? "");
  const sourceId = String(form.get("sourceId") ?? "");
  const typePreuve = String(form.get("typePreuve") ?? "");
  const categorie = String(form.get("categorie") ?? "");
  const commentaire = form.get("commentaire");
  const file = form.get("file");
  if (
    !moduleAllowed(moduleSource)
    || !/^[A-Za-z0-9_-]{1,64}$/.test(sourceId)
    || !["voice", "signature", "document", "note"].includes(typePreuve)
  ) {
    return NextResponse.json({ error: "Preuve refusee." }, { status: 400 });
  }
  if (!canUseModule(user, moduleSource)) {
    return NextResponse.json({ error: "Acces refuse." }, { status: 403 });
  }
  const supabase = createAdminSupabaseClient();
  const companies = recordedCompaniesForUser(user);
  if (await deliveryDenied(supabase, moduleSource, sourceId, companies)) {
    return NextResponse.json({ error: "Acces refuse pour cette entreprise." }, { status: 403 });
  }

  let urlFichier = "";
  let mimeType: string | null = null;
  let taille: number | null = null;
  let nom = String(form.get("nom") ?? "");
  if (typePreuve !== "note") {
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Fichier requis." }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "Fichier trop volumineux." }, { status: 400 });
    }
    const storageName = `${typePreuve}-${Date.now()}-${safeFileName(file.name)}`;
    const storagePath = `operation-proofs/${moduleSource}/${sourceId}/${storageName}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const uploaded = await supabase.storage.from(BUCKET).upload(storagePath, bytes, {
      contentType: file.type || "application/octet-stream",
      upsert: false,
    });
    if (uploaded.error) {
      return NextResponse.json({ error: "Echec envoi du fichier." }, { status: 400 });
    }
    urlFichier = `storage://${BUCKET}/${storagePath}`;
    mimeType = file.type || null;
    taille = file.size;
    nom = nom || file.name || storageName;
  } else {
    const note = String(commentaire ?? "").trim();
    if (!note) {
      return NextResponse.json({ error: "Note vide." }, { status: 400 });
    }
    nom = nom || `note-${Date.now()}`;
    mimeType = "text/plain";
    taille = note.length;
  }

  const inserted = await supabase.from("operation_proofs").insert({
    module_source: moduleSource,
    source_id: sourceId,
    type_preuve: typePreuve,
    categorie: categorie || null,
    nom,
    date_heure: new Date().toISOString(),
    cree_par: user.id,
    url_fichier: urlFichier,
    mime_type: mimeType,
    taille,
    commentaire: typeof commentaire === "string" ? commentaire : null,
    statut: "captured",
  });
  if (inserted.error) {
    return NextResponse.json({ error: "Enregistrement impossible." }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
