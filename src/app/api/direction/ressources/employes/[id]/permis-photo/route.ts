import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedRequestUser } from "@/app/lib/account-requests.server";
import { employeeVisibleToOrganization } from "@/app/direction/ressources/employes/employee-profile-shared";
import { createAdminSupabaseClient } from "@/app/lib/supabase/admin";

export const dynamic = "force-dynamic";

const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function extensionFor(type: string, fileName: string) {
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  if (type === "image/jpeg") return "jpg";
  const fromName = fileName.split(".").pop()?.toLowerCase();
  if (fromName === "png" || fromName === "webp" || fromName === "jpg" || fromName === "jpeg") {
    return fromName === "jpeg" ? "jpg" : fromName;
  }
  return "jpg";
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const { user, role, organizationId } = await getAuthenticatedRequestUser(req);
    if (!user) {
      return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
    }
    if (role !== "direction" && role !== "admin") {
      return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
    }
    if (!organizationId) {
      return NextResponse.json({ error: "Membership organisation active requise." }, { status: 403 });
    }

    const employeeId = Number.parseInt((await ctx.params).id, 10);
    if (!Number.isFinite(employeeId) || employeeId < 1) {
      return NextResponse.json({ error: "Identifiant employé invalide." }, { status: 400 });
    }

    const form = await req.formData();
    const side = String(form.get("side") ?? "");
    const file = form.get("file");
    if (side !== "recto" && side !== "verso") {
      return NextResponse.json({ error: "Côté recto ou verso requis." }, { status: 400 });
    }
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Fichier requis." }, { status: 400 });
    }
    if (!ALLOWED_TYPES.has(file.type) || file.size < 1 || file.size > MAX_BYTES) {
      return NextResponse.json({ error: "Image jpg, png ou webp de 8 Mo maximum." }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const fiche = await admin
      .from("chauffeurs")
      .select("id, organization_id")
      .eq("id", employeeId)
      .maybeSingle();
    if (fiche.error || !fiche.data) {
      return NextResponse.json({ error: "Fiche introuvable." }, { status: 404 });
    }
    const organization =
      typeof (fiche.data as { organization_id?: unknown }).organization_id === "string"
        ? (fiche.data as { organization_id: string }).organization_id
        : null;
    if (!employeeVisibleToOrganization(organization, organizationId)) {
      return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
    }

    const path = `permis/${employeeId}/${side}-${Date.now()}.${extensionFor(file.type, file.name)}`;
    const uploaded = await admin.storage.from("chauffeurs-documents").upload(path, new Uint8Array(await file.arrayBuffer()), {
      contentType: file.type,
      upsert: false,
    });
    if (uploaded.error) {
      return NextResponse.json({ error: "Échec de l'envoi de la photo." }, { status: 400 });
    }
    const publicUrl = admin.storage.from("chauffeurs-documents").getPublicUrl(path).data.publicUrl;
    return NextResponse.json({ url: publicUrl, side });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur envoi photo." },
      { status: 500 }
    );
  }
}
