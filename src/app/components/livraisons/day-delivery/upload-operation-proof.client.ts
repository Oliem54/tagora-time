export type OperationProofModuleSource =
  | "livraison"
  | "ramassage"
  | "dossier"
  | "service_case"
  | "helpdesk_ticket"
  | "delivery_incident";

type UploadFileParams = {
  moduleSource: OperationProofModuleSource;
  sourceId: number | string;
  typePreuve: "voice" | "signature" | "document";
  file: File;
  categorie: string;
  commentaire?: string | null;
};

async function postProof(form: FormData): Promise<{ ok: true } | { ok: false; message: string }> {
  const response = await fetch("/api/operation-proofs/file", {
    method: "POST",
    body: form,
    credentials: "same-origin",
  });
  if (!response.ok) {
    return { ok: false, message: "Echec envoi du fichier." };
  }
  return { ok: true };
}

export async function uploadOperationProofFile(
  params: UploadFileParams
): Promise<{ ok: true } | { ok: false; message: string }> {
  const form = new FormData();
  form.set("moduleSource", params.moduleSource);
  form.set("sourceId", String(params.sourceId));
  form.set("typePreuve", params.typePreuve);
  form.set("categorie", params.categorie);
  form.set("commentaire", params.commentaire ?? "");
  form.set("file", params.file);
  return postProof(form);
}

export async function uploadOperationProofPhoto(params: {
  moduleSource: OperationProofModuleSource;
  sourceId: number | string;
  file: File;
  clientLabel: string;
  commentaire?: string | null;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  return uploadOperationProofFile({
    moduleSource: params.moduleSource,
    sourceId: params.sourceId,
    typePreuve: "document",
    file: params.file,
    categorie: "photo",
    commentaire: params.commentaire ?? `Photo terrain — ${params.clientLabel}`,
  });
}

export async function saveOperationProofNote(params: {
  moduleSource: OperationProofModuleSource;
  sourceId: number | string;
  note: string;
  categorie?: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const trimmed = params.note.trim();
  if (!trimmed) {
    return { ok: false, message: "Ecrivez une note avant d enregistrer." };
  }
  const form = new FormData();
  form.set("moduleSource", params.moduleSource);
  form.set("sourceId", String(params.sourceId));
  form.set("typePreuve", "note");
  form.set(
    "categorie",
    params.categorie ??
      (params.moduleSource === "ramassage" ? "preuve_ramassage" : "preuve_livraison")
  );
  form.set("commentaire", trimmed);
  const response = await fetch("/api/operation-proofs/file", {
    method: "POST",
    body: form,
    credentials: "same-origin",
  });
  if (!response.ok) {
    return { ok: false, message: "Impossible d enregistrer la note." };
  }
  return { ok: true };
}

export async function loadOperationProofs(params: {
  moduleSource: OperationProofModuleSource;
  sourceId: number | string;
}): Promise<{ ok: true; proofs: unknown[] } | { ok: false; message: string }> {
  const query = new URLSearchParams({
    moduleSource: params.moduleSource,
    sourceId: String(params.sourceId),
  });
  const response = await fetch(`/api/operation-proofs/file?${query.toString()}`, {
    cache: "no-store",
    credentials: "same-origin",
  });
  if (!response.ok) {
    return { ok: false, message: "Impossible de charger les preuves." };
  }
  const body = (await response.json()) as { proofs?: unknown[] };
  return { ok: true, proofs: body.proofs ?? [] };
}
