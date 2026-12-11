import { NextRequest, NextResponse } from "next/server";
import {
  isEmployeeDossierStatut,
  loadOwnedDossier,
  requireOwnedDossierAccess,
} from "@/app/lib/employe-dossiers.server";
import { hasUserPermission } from "@/app/lib/auth/permissions";

export const dynamic = "force-dynamic";

function parseId(raw: string) {
  const id = Number.parseInt(raw, 10);
  return Number.isFinite(id) && id > 0 ? id : null;
}

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const access = await requireOwnedDossierAccess(req);
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }
    const dossierId = parseId((await ctx.params).id);
    if (!dossierId) {
      return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
    }
    const dossier = await loadOwnedDossier(access.admin, access.user.id, dossierId);
    if (!dossier) {
      return NextResponse.json({ error: "Intervention introuvable." }, { status: 404 });
    }
    const canReadDocuments = hasUserPermission(access.user, "documents");
    const notes = canReadDocuments
      ? await access.admin
          .from("notes_dossier")
          .select("id, contenu, created_at")
          .eq("dossier_id", dossierId)
          .order("created_at", { ascending: false })
      : { data: [], error: null };
    const photos = canReadDocuments
      ? await access.admin
          .from("photos_dossier")
          .select("id, image_url, proof_type, proof_name, linked_record_type, linked_record_id, created_at")
          .eq("dossier_id", dossierId)
          .order("id", { ascending: false })
      : { data: [], error: null };
    if (notes.error || photos.error) {
      return NextResponse.json(
        { error: notes.error?.message ?? photos.error?.message ?? "Lecture impossible." },
        { status: 400 }
      );
    }
    return NextResponse.json({
      dossier,
      notes: notes.data ?? [],
      photos: photos.data ?? [],
      documentsVisible: canReadDocuments,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const access = await requireOwnedDossierAccess(req);
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }
    const dossierId = parseId((await ctx.params).id);
    if (!dossierId) {
      return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
    }
    const body = (await req.json().catch(() => null)) as { statut?: unknown } | null;
    const statut = typeof body?.statut === "string" ? body.statut : "";
    if (!isEmployeeDossierStatut(statut)) {
      return NextResponse.json({ error: "Statut invalide." }, { status: 400 });
    }
    const owned = await loadOwnedDossier(access.admin, access.user.id, dossierId);
    if (!owned) {
      return NextResponse.json({ error: "Intervention introuvable." }, { status: 404 });
    }
    const updated = await access.admin
      .from("dossiers")
      .update({ statut })
      .eq("id", dossierId)
      .eq("user_id", access.user.id)
      .select("id, statut")
      .maybeSingle();
    if (updated.error || !updated.data) {
      return NextResponse.json({ error: updated.error?.message ?? "Mise à jour impossible." }, { status: 400 });
    }
    return NextResponse.json({ dossier: updated.data });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const access = await requireOwnedDossierAccess(req);
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }
    const dossierId = parseId((await ctx.params).id);
    if (!dossierId) {
      return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
    }
    const owned = await loadOwnedDossier(access.admin, access.user.id, dossierId);
    if (!owned) {
      return NextResponse.json({ error: "Intervention introuvable." }, { status: 404 });
    }
    const statut = typeof owned.statut === "string" ? owned.statut : "Nouveau";
    if (statut !== "Nouveau") {
      return NextResponse.json({ error: "Seul un dossier nouveau peut être supprimé." }, { status: 409 });
    }
    const deleted = await access.admin
      .from("dossiers")
      .delete()
      .eq("id", dossierId)
      .eq("user_id", access.user.id);
    if (deleted.error) {
      return NextResponse.json({ error: deleted.error.message }, { status: 400 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur." },
      { status: 500 }
    );
  }
}
