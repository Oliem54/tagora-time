import { NextRequest, NextResponse } from "next/server";
import { hasUserPermission } from "@/app/lib/auth/permissions";
import { loadOwnedDossier, requireOwnedDossierAccess } from "@/app/lib/employe-dossiers.server";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const access = await requireOwnedDossierAccess(req);
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }
    if (!hasUserPermission(access.user, "documents")) {
      return NextResponse.json({ error: "Permission documents requise." }, { status: 403 });
    }
    const dossierId = Number.parseInt((await ctx.params).id, 10);
    if (!Number.isFinite(dossierId) || dossierId < 1) {
      return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
    }
    const body = (await req.json().catch(() => null)) as { contenu?: unknown } | null;
    const contenu = typeof body?.contenu === "string" ? body.contenu.trim() : "";
    if (!contenu) {
      return NextResponse.json({ error: "Note vide." }, { status: 400 });
    }
    const owned = await loadOwnedDossier(access.admin, access.user.id, dossierId);
    if (!owned) {
      return NextResponse.json({ error: "Intervention introuvable." }, { status: 404 });
    }
    const inserted = await access.admin.from("notes_dossier").insert({
      dossier_id: dossierId,
      contenu,
      user_id: access.user.id,
    }).select("id").maybeSingle();
    if (inserted.error) {
      return NextResponse.json({ error: inserted.error.message }, { status: 400 });
    }
    const notes = Number(owned.nb_notes ?? 0);
    await access.admin
      .from("dossiers")
      .update({ nb_notes: notes + 1 })
      .eq("id", dossierId)
      .eq("user_id", access.user.id);
    return NextResponse.json({ success: true, id: inserted.data?.id ?? null });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur serveur." },
      { status: 500 }
    );
  }
}
