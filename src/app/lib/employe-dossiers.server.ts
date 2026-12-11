import "server-only";

import type { NextRequest } from "next/server";
import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { hasUserPermission } from "@/app/lib/auth/permissions";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";

const DOSSIER_STATUTS = ["Nouveau", "En cours", "Terminé"] as const;

export function isEmployeeDossierStatut(value: string): value is (typeof DOSSIER_STATUTS)[number] {
  return (DOSSIER_STATUTS as readonly string[]).includes(value);
}

function isVideo(url: string) {
  const lower = url.toLowerCase();
  return [".mp4", ".mov", ".webm", ".avi", ".mkv"].some((suffix) => lower.endsWith(suffix));
}

export async function requireOwnedDossierAccess(req: NextRequest) {
  const { user } = await getAuthenticatedRequestUser(req);
  if (!user) {
    return { ok: false as const, status: 401, error: "Authentification requise." };
  }
  if (!hasUserPermission(user, "dossiers")) {
    return { ok: false as const, status: 403, error: "Permission dossiers requise." };
  }
  return { ok: true as const, user, admin: createAdminSupabaseClient() };
}

export async function loadOwnedDossier(
  admin: ReturnType<typeof createAdminSupabaseClient>,
  userId: string,
  dossierId: number
) {
  const row = await admin
    .from("dossiers")
    .select("id, nom, client, description, statut, created_at, user_id, nb_photos, nb_notes, nb_fichiers")
    .eq("id", dossierId)
    .eq("user_id", userId)
    .maybeSingle();
  if (row.error || !row.data) return null;
  return row.data as Record<string, unknown>;
}

export async function listOwnedDossierCards(
  admin: ReturnType<typeof createAdminSupabaseClient>,
  userId: string
) {
  const dossiers = await admin
    .from("dossiers")
    .select("id, nom, client, description, statut, created_at")
    .eq("user_id", userId)
    .order("id", { ascending: false });
  if (dossiers.error) {
    throw new Error(dossiers.error.message);
  }
  const rows = (dossiers.data ?? []).filter((row) => {
    const record = row as { nom?: string | null; client?: string | null; description?: string | null };
    return Boolean(record.nom?.trim() || record.client?.trim() || record.description?.trim());
  });
  const ids = rows.map((row) => Number((row as { id: number }).id));
  const notesByDossier: Record<number, number> = {};
  const photosByDossier: Record<number, { photos: number; videos: number; preview: string | null }> = {};
  if (ids.length > 0) {
    const notes = await admin.from("notes_dossier").select("id, dossier_id").in("dossier_id", ids);
    if (notes.error) throw new Error(notes.error.message);
    for (const note of notes.data ?? []) {
      const dossierId = Number((note as { dossier_id: number }).dossier_id);
      notesByDossier[dossierId] = (notesByDossier[dossierId] ?? 0) + 1;
    }
    const photos = await admin
      .from("photos_dossier")
      .select("id, dossier_id, image_url")
      .in("dossier_id", ids)
      .order("id", { ascending: false });
    if (photos.error) throw new Error(photos.error.message);
    for (const photo of photos.data ?? []) {
      const record = photo as { dossier_id: number; image_url: string | null };
      const dossierId = Number(record.dossier_id);
      const current = photosByDossier[dossierId] ?? { photos: 0, videos: 0, preview: null };
      if (record.image_url && isVideo(record.image_url)) current.videos += 1;
      else if (record.image_url) {
        current.photos += 1;
        current.preview ??= record.image_url;
      }
      photosByDossier[dossierId] = current;
    }
  }
  return rows.map((row) => {
    const record = row as {
      id: number;
      nom: string | null;
      client: string | null;
      description: string | null;
      statut: string | null;
      created_at: string | null;
    };
    const media = photosByDossier[record.id] ?? { photos: 0, videos: 0, preview: null };
    return {
      id: record.id,
      nom: record.nom,
      client: record.client,
      description: record.description,
      statut: record.statut || "Nouveau",
      createdAt: record.created_at,
      notesCount: notesByDossier[record.id] ?? 0,
      photosCount: media.photos,
      videosCount: media.videos,
      fichiersCount: media.photos + media.videos,
      previewUrl: media.preview,
    };
  });
}
