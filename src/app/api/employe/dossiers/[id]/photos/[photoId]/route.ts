import { NextRequest, NextResponse } from "next/server";
import { hasUserPermission } from "@/app/lib/auth/permissions";
import { loadOwnedDossier, requireOwnedDossierAccess } from "@/app/lib/employe-dossiers.server";

export const dynamic = "force-dynamic";

function isVideo(url: string) {
  const lower = url.toLowerCase();
  return [".mp4", ".mov", ".webm", ".avi", ".mkv"].some((suffix) => lower.endsWith(suffix));
}

function isAudio(url: string) {
  const lower = url.toLowerCase();
  return [".mp3", ".wav", ".m4a", ".aac", ".ogg", ".caf"].some((suffix) => lower.endsWith(suffix));
}

export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ id: string; photoId: string }> }
) {
  try {
    const access = await requireOwnedDossierAccess(req);
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }
    if (!hasUserPermission(access.user, "documents")) {
      return NextResponse.json({ error: "Permission documents requise." }, { status: 403 });
    }
    const params = await ctx.params;
    const dossierId = Number.parseInt(params.id, 10);
    const photoId = Number.parseInt(params.photoId, 10);
    if (!Number.isFinite(dossierId) || !Number.isFinite(photoId)) {
      return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
    }
    const owned = await loadOwnedDossier(access.admin, access.user.id, dossierId);
    if (!owned) {
      return NextResponse.json({ error: "Intervention introuvable." }, { status: 404 });
    }
    const photo = await access.admin
      .from("photos_dossier")
      .select("id, image_url")
      .eq("id", photoId)
      .eq("dossier_id", dossierId)
      .maybeSingle();
    if (photo.error || !photo.data) {
      return NextResponse.json({ error: "Fichier introuvable." }, { status: 404 });
    }
    const deleted = await access.admin
      .from("photos_dossier")
      .delete()
      .eq("id", photoId)
      .eq("dossier_id", dossierId);
    if (deleted.error) {
      return NextResponse.json({ error: deleted.error.message }, { status: 400 });
    }
    const imageUrl = String((photo.data as { image_url?: unknown }).image_url ?? "");
    const media = imageUrl && (isVideo(imageUrl) || isAudio(imageUrl));
    await access.admin
      .from("dossiers")
      .update({
        nb_photos: media ? Number(owned.nb_photos ?? 0) : Math.max(Number(owned.nb_photos ?? 0) - 1, 0),
        nb_fichiers: Math.max(Number(owned.nb_fichiers ?? 0) - 1, 0),
      })
      .eq("id", dossierId)
      .eq("user_id", access.user.id);
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur." },
      { status: 500 }
    );
  }
}
