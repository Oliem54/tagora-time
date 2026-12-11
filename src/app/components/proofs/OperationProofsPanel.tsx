"use client";

import Image from "next/image";
import { type ChangeEvent, type PointerEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import VoiceCaptureStatus from "@/app/components/livraisons/day-delivery/VoiceCaptureStatus";
import {
  loadOperationProofs,
  saveOperationProofNote,
  uploadOperationProofFile,
} from "@/app/components/livraisons/day-delivery/upload-operation-proof.client";
import FormField from "@/app/components/ui/FormField";
import {
  elapsedSecondsSince,
  type VoiceCapturePhase,
} from "@/app/lib/livraisons/voice-capture-status.shared";
import HororaActionConfirm, {
  type HororaActionConfirmState,
} from "@/app/components/horora/HororaActionConfirm";
import AppCard from "@/app/components/ui/AppCard";
import PrimaryButton from "@/app/components/ui/PrimaryButton";
import SecondaryButton from "@/app/components/ui/SecondaryButton";
import { useCurrentAccess } from "@/app/hooks/useCurrentAccess";
import {
  blCategoryForModule,
  canDeleteOperationDocument,
  DOCUMENT_BADGE_STYLES,
  getDocumentBadgeLabel,
} from "@/app/lib/operation-proof-documents.shared";

export type ModuleSource =
  | "dossier"
  | "livraison"
  | "ramassage"
  | "service_case"
  | "helpdesk_ticket"
  | "delivery_incident";

type ProofType = "document" | "voice" | "signature" | "note";

/** Types métier pour les fichiers (colonne `categorie`, `type_preuve` = document). */
export const OPERATION_DOCUMENT_CATEGORIES = [
  "facture",
  "bon_livraison",
  "bon_ramassage",
  "preuve_signee",
  "photo",
  "autre",
] as const;

export type OperationDocumentCategory = (typeof OPERATION_DOCUMENT_CATEGORIES)[number];

const DOCUMENT_CATEGORY_LABELS: Record<OperationDocumentCategory, string> = {
  facture: "Facture",
  bon_livraison: "Bon de livraison",
  bon_ramassage: "Bon de ramassage",
  preuve_signee: "Preuve signée",
  photo: "Photo",
  autre: "Autre document",
};

function documentCategoryLabel(categorie: string | null): string {
  if (!categorie) return "Document";
  if (categorie in DOCUMENT_CATEGORY_LABELS) {
    return DOCUMENT_CATEGORY_LABELS[categorie as OperationDocumentCategory];
  }
  return categorie;
}

type OperationProofRow = {
  id: string;
  module_source: ModuleSource;
  source_id: string;
  type_preuve: ProofType;
  categorie: string | null;
  nom: string;
  date_heure: string;
  cree_par: string | null;
  url_fichier: string;
  mime_type: string | null;
  taille: number | null;
  commentaire: string | null;
  statut: string | null;
};

type Props = {
  moduleSource: ModuleSource;
  sourceId: string | number;
  categorieParDefaut: string;
  titre?: string;
  commentairePlaceholder?: string;
  compact?: boolean;
  onProofsChanged?: () => void;
};

function formatProofDate(value: string | null | undefined) {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "-";
  return parsed.toLocaleString("fr-CA");
}

function shortUserRef(id: string | null | undefined) {
  if (!id) return "—";
  return id.length > 10 ? `${id.slice(0, 8)}…` : id;
}

export function isPendingOperationId(sourceId: string | number | null | undefined) {
  if (sourceId == null || sourceId === "") return true;
  const parsed = Number(sourceId);
  return !Number.isFinite(parsed) || parsed <= 0;
}

/** Carte visible pendant la création, avant qu’un ID livraison/ramassage existe. */
export function OperationDocumentsPendingCard({
  moduleSource,
  compact = false,
}: {
  moduleSource: "livraison" | "ramassage";
  compact?: boolean;
}) {
  const operationLabel = moduleSource === "ramassage" ? "ramassage" : "livraison";
  const quickLabels = [
    "Ajouter BL",
    "Ajouter facture",
    "Ajouter preuve",
    "Ajouter photo",
    "Ajouter autre",
  ];

  return (
    <AppCard
      className={compact ? "ui-stack-xs" : "ui-stack-sm"}
      tone="default"
      style={{
        border: "1px solid rgba(205, 219, 238, 0.95)",
        borderRadius: 14,
        boxShadow: "0 6px 20px rgba(15, 41, 72, 0.06)",
      }}
    >
      <div className="ui-eyebrow" style={{ letterSpacing: "0.12em" }}>
        Documents et preuves
      </div>
      <p className="ui-text-muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>
        Les documents pourront être ajoutés après l&apos;enregistrement. Enregistrez le{" "}
        {operationLabel}, puis ajoutez un bon de livraison, une facture ou une preuve dans cette
        section.
      </p>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 8,
          marginTop: 12,
          opacity: 0.55,
          pointerEvents: "none",
        }}
        aria-hidden
      >
        {quickLabels.map((label, index) => (
          <span
            key={label}
            className={index === 0 ? "tagora-dark-action" : "tagora-dark-outline-action"}
            style={{
              fontSize: 13,
              padding: "8px 12px",
              borderRadius: 10,
              display: "inline-flex",
              alignItems: "center",
            }}
          >
            {label}
          </span>
        ))}
      </div>
    </AppCard>
  );
}

export default function OperationProofsPanel({
  moduleSource,
  sourceId,
  categorieParDefaut,
  titre = "Preuves",
  commentairePlaceholder = "Commentaire optionnel",
  compact = false,
  onProofsChanged,
}: Props) {
  const sourceIdText = String(sourceId);
  const showOperationDocuments =
    moduleSource === "livraison" || moduleSource === "ramassage";

  const [proofs, setProofs] = useState<OperationProofRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [commentaire, setCommentaire] = useState("");
  const [documentCategory, setDocumentCategory] = useState<OperationDocumentCategory>("autre");
  const [documentNote, setDocumentNote] = useState("");
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<HororaActionConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const documentFileInputRef = useRef<HTMLInputElement | null>(null);
  const quickUploadInputRef = useRef<HTMLInputElement | null>(null);
  const quickUploadCategoryRef = useRef<OperationDocumentCategory>("autre");
  const { user, role } = useCurrentAccess();
  const [recordingSupported, setRecordingSupported] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [voiceOpening, setVoiceOpening] = useState(false);
  const [voicePhase, setVoicePhase] = useState<VoiceCapturePhase>("ready");
  const [voiceElapsedSeconds, setVoiceElapsedSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState("");
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const voiceStartedAtRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const signatureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const [hasSignature, setHasSignature] = useState(false);
  const hasVoiceProof = useMemo(
    () => proofs.some((proof) => proof.type_preuve === "voice"),
    [proofs]
  );
  const hasSignatureProof = useMemo(
    () => proofs.some((proof) => proof.type_preuve === "signature"),
    [proofs]
  );

  const fileDocuments = useMemo(
    () => proofs.filter((p) => p.type_preuve === "document"),
    [proofs]
  );
  const otherProofs = useMemo(
    () => proofs.filter((p) => p.type_preuve !== "document"),
    [proofs]
  );

  const loadProofs = useCallback(async () => {
    setLoading(true);
    const loaded = await loadOperationProofs({ moduleSource, sourceId: sourceIdText });
    if (!loaded.ok) {
      setProofs([]);
      setFeedback("Impossible de charger les preuves.");
    } else {
      setProofs(loaded.proofs as OperationProofRow[]);
      setFeedback("");
    }
    setLoading(false);
    onProofsChanged?.();
  }, [moduleSource, onProofsChanged, sourceIdText]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadProofs();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadProofs]);

  useEffect(() => {
    const supportTimer = window.setTimeout(() => {
      setRecordingSupported(
        typeof window !== "undefined"
        && typeof navigator !== "undefined"
        && typeof navigator.mediaDevices?.getUserMedia === "function"
        && typeof window.MediaRecorder !== "undefined"
      );
    }, 0);
    return () => window.clearTimeout(supportTimer);
  }, []);

  useEffect(() => {
    if (voicePhase !== "recording") return;
    const tick = () => {
      setVoiceElapsedSeconds(elapsedSecondsSince(voiceStartedAtRef.current ?? Number.NaN, Date.now()));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [voicePhase]);

  useEffect(() => {
    return () => {
      if (audioPreviewUrl) {
        URL.revokeObjectURL(audioPreviewUrl);
      }
    };
  }, [audioPreviewUrl]);

  type UploadExtra = {
    categorieOverride?: string;
    commentaireOverride?: string | null;
  };

  const uploadProof = useCallback(
    async (file: File, typePreuve: ProofType, extra?: UploadExtra) => {
      setUploading(true);
      setFeedback("");
      const categorieRow =
        extra?.categorieOverride !== undefined ? extra.categorieOverride : categorieParDefaut;
      const commentaireRow =
        extra && Object.prototype.hasOwnProperty.call(extra, "commentaireOverride")
          ? extra.commentaireOverride ?? null
          : commentaire.trim() || null;
      const uploaded = await uploadOperationProofFile({
        moduleSource,
        sourceId: sourceIdText,
        typePreuve: typePreuve === "note" ? "document" : typePreuve,
        file,
        categorie: categorieRow,
        commentaire: commentaireRow,
      });
      if (!uploaded.ok) {
        setFeedback(uploaded.message);
        setUploading(false);
        return;
      }

      setCommentaire("");
      setUploading(false);
      await loadProofs();
    },
    [categorieParDefaut, commentaire, loadProofs, moduleSource, sourceIdText]
  );

  const saveTextNote = useCallback(async () => {
    const note = commentaire.trim();
    if (!note) {
      setFeedback("Ecris une note avant d'enregistrer.");
      return;
    }
    setUploading(true);
    const saved = await saveOperationProofNote({
      moduleSource,
      sourceId: sourceIdText,
      note,
      categorie: categorieParDefaut,
    });
    setUploading(false);
    if (!saved.ok) {
      setFeedback(saved.message);
      return;
    }
    setCommentaire("");
    setFeedback("Note enregistree.");
    await loadProofs();
  }, [categorieParDefaut, commentaire, loadProofs, moduleSource, sourceIdText]);

  const handleLegacyDocument = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    await uploadProof(file, "document");
    event.target.value = "";
  };

  const handleDocumentFilePick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setDocumentFile(file ?? null);
  };

  const handleAddOperationDocument = async () => {
    if (!documentFile) {
      setFeedback("Choisissez un fichier à joindre.");
      return;
    }
    setFeedback("");
    await uploadProof(documentFile, "document", {
      categorieOverride: documentCategory,
      commentaireOverride: documentNote.trim() || null,
    });
    setDocumentFile(null);
    setDocumentNote("");
    if (documentFileInputRef.current) {
      documentFileInputRef.current.value = "";
    }
  };

  const triggerQuickUpload = (category: OperationDocumentCategory) => {
    quickUploadCategoryRef.current = category;
    quickUploadInputRef.current?.click();
  };

  const handleQuickUploadPick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setFeedback("");
    await uploadProof(file, "document", {
      categorieOverride: quickUploadCategoryRef.current,
      commentaireOverride: documentNote.trim() || null,
    });
  };

  const handleDeleteDocument = async (doc: OperationProofRow, confirmed = false) => {
    const label = getDocumentBadgeLabel(doc.categorie, moduleSource);
    if (!confirmed) {
      setPendingConfirm({
        title: `Supprimer ce document (${label}) : ${doc.nom || "sans nom"} ?`,
        detail: "Cette action est définitive.",
        confirmLabel: "Supprimer",
        run: () => handleDeleteDocument(doc, true),
      });
      return;
    }

    setDeletingId(doc.id);
    setFeedback("");
    try {
      const response = await fetch(`/api/operation-proofs/${doc.id}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setFeedback(payload.error || "Suppression impossible.");
        return;
      }
      setFeedback("Document supprimé.");
      await loadProofs();
    } catch {
      setFeedback("Suppression impossible.");
    } finally {
      setDeletingId(null);
    }
  };

  const canDeleteDoc = useCallback(
    (doc: OperationProofRow) =>
      canDeleteOperationDocument({
        role,
        userId: user?.id ?? null,
        creePar: doc.cree_par,
        categorie: doc.categorie,
      }),
    [role, user?.id]
  );

  const renderDocumentBadge = (doc: OperationProofRow) => {
    const badge = getDocumentBadgeLabel(doc.categorie, moduleSource);
    const style = DOCUMENT_BADGE_STYLES[badge];
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          padding: "3px 10px",
          borderRadius: 999,
          fontSize: 11,
          fontWeight: 800,
          letterSpacing: "0.04em",
          textTransform: "uppercase",
          background: style.background,
          color: style.color,
          border: `1px solid ${style.border}`,
        }}
      >
        {badge}
      </span>
    );
  };

  const startVoiceRecording = async () => {
    if (!recordingSupported) {
      setVoicePhase("ready");
      setVoiceError("Micro non supporte ou navigateur incompatible.");
      return;
    }
    if (isRecording || voiceOpening) return;
    setVoiceOpening(true);
    setVoiceError("");
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (evt) => {
        if (evt.data.size > 0) {
          audioChunksRef.current.push(evt.data);
        }
      };
      recorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        setAudioBlob(blob);
        setAudioPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return URL.createObjectURL(blob);
        });
        stream?.getTracks().forEach((track) => track.stop());
        setIsRecording(false);
        setVoicePhase((current) => (current === "saving" || current === "saved" ? current : "stopped"));
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      if (recorder.state !== "recording") {
        stream.getTracks().forEach((track) => track.stop());
        setIsRecording(false);
        setVoicePhase("ready");
        setVoiceError("Le micro n'a pas demarre.");
        return;
      }
      voiceStartedAtRef.current = Date.now();
      setVoiceElapsedSeconds(0);
      setIsRecording(true);
      setVoicePhase("recording");
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      const errorName = error instanceof Error ? error.name.toLowerCase() : "";
      setVoicePhase("ready");
      if (
        message.includes("requested device not found")
        || message.includes("notfounderror")
        || errorName.includes("notfounderror")
        || message.includes("not found")
      ) {
        setVoiceError("Aucun micro detecte sur cet appareil ou navigateur.");
        return;
      }
      if (message.includes("permission") || message.includes("denied") || message.includes("notallowed")) {
        setVoiceError("Permission micro refusee. Autorise le micro puis reessaie.");
        return;
      }
      setVoiceError("Micro indisponible ou navigateur incompatible.");
    } finally {
      setVoiceOpening(false);
    }
  };

  const stopVoiceRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "recording") return;
    recorder.stop();
  };

  const resetVoiceRecording = () => {
    if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    setAudioPreviewUrl(null);
    setAudioBlob(null);
    voiceStartedAtRef.current = null;
    setVoiceElapsedSeconds(0);
    setVoiceError("");
    setIsRecording(false);
    setVoicePhase("ready");
  };

  const saveVoiceRecording = async () => {
    if (!audioBlob || voicePhase === "saving" || voicePhase === "saved") return;
    const file = new File([audioBlob], `vocal-${Date.now()}.webm`, {
      type: audioBlob.type || "audio/webm",
    });
    setUploading(true);
    setVoiceError("");
    setVoicePhase("saving");
    const uploaded = await uploadOperationProofFile({
      moduleSource,
      sourceId: sourceIdText,
      typePreuve: "voice",
      file,
      categorie: categorieParDefaut,
      commentaire: commentaire.trim() || null,
    });
    setUploading(false);
    if (!uploaded.ok) {
      setVoicePhase("error");
      setVoiceError(uploaded.message);
      return;
    }
    setCommentaire("");
    setVoicePhase("saved");
    await loadProofs();
  };

  const getCanvasPoint = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = signatureCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const startSignature = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = signatureCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { x, y } = getCanvasPoint(event);
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    isDrawingRef.current = true;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#0f172a";
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const moveSignature = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = signatureCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { x, y } = getCanvasPoint(event);
    event.preventDefault();
    ctx.lineTo(x, y);
    ctx.stroke();
    setHasSignature(true);
  };

  const endSignature = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = signatureCanvasRef.current;
    if (!canvas) return;
    event.preventDefault();
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    isDrawingRef.current = false;
  };

  const clearSignature = () => {
    const canvas = signatureCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasSignature(false);
  };

  const saveSignature = async () => {
    const canvas = signatureCanvasRef.current;
    if (!canvas || !hasSignature) return;
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((value) => resolve(value), "image/png");
    });
    if (!blob) {
      setFeedback("Impossible de generer la signature.");
      return;
    }
    const file = new File([blob], `signature-${Date.now()}.png`, {
      type: "image/png",
    });
    await uploadProof(file, "signature");
    clearSignature();
  };

  const renderProofPreview = (proof: OperationProofRow) => {
    if (proof.type_preuve === "note") {
      return <div className="ui-text-muted">{proof.commentaire || "-"}</div>;
    }
    if (proof.type_preuve === "voice") {
      return <audio controls src={proof.url_fichier} style={{ width: "100%" }} />;
    }
    if (proof.mime_type?.startsWith("image/")) {
      return (
        <Image
          src={proof.url_fichier}
          alt={proof.nom}
          width={640}
          height={280}
          unoptimized
          style={{ width: "100%", height: 140, objectFit: "cover", borderRadius: 10 }}
        />
      );
    }
    return (
      <a
        href={proof.url_fichier}
        target="_blank"
        rel="noopener noreferrer"
        className="tagora-dark-outline-action"
        style={{ textDecoration: "none", textAlign: "center", padding: "10px 12px", borderRadius: 10 }}
      >
        Ouvrir / telecharger
      </a>
    );
  };

  const gap = compact ? 8 : 12;

  return (
    <div className={compact ? "ui-stack-sm" : "ui-stack-md"}>
      <HororaActionConfirm
        request={pendingConfirm}
        busy={confirmBusy}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          const request = pendingConfirm;
          const run = request?.run;
          if (!run || confirmBusy) return;
          setConfirmBusy(true);
          void run().finally(() => {
            setConfirmBusy(false);
            setPendingConfirm((current) => (current === request ? null : current));
          });
        }}
      />
      {showOperationDocuments ? (
        <AppCard
          className={compact ? "ui-stack-xs" : "ui-stack-sm"}
          tone="default"
          style={{
            border: "1px solid rgba(205, 219, 238, 0.95)",
            borderRadius: 14,
            boxShadow: "0 6px 20px rgba(15, 41, 72, 0.06)",
          }}
        >
          <div className="ui-eyebrow" style={{ letterSpacing: "0.12em" }}>
            Documents et preuves
          </div>
          <p className="ui-text-muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>
            Bons, factures, photos et pièces jointes liés à cette opération.
          </p>

          <input
            ref={quickUploadInputRef}
            type="file"
            accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
            onChange={(e) => void handleQuickUploadPick(e)}
            style={{ display: "none" }}
          />

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
            <button
              type="button"
              className="tagora-dark-action"
              disabled={uploading}
              onClick={() => triggerQuickUpload(blCategoryForModule(moduleSource))}
              style={{ fontSize: 13, padding: "8px 12px" }}
            >
              Ajouter BL
            </button>
            <button
              type="button"
              className="tagora-dark-outline-action"
              disabled={uploading}
              onClick={() => triggerQuickUpload("facture")}
              style={{ fontSize: 13, padding: "8px 12px" }}
            >
              Ajouter facture
            </button>
            <button
              type="button"
              className="tagora-dark-outline-action"
              disabled={uploading}
              onClick={() => triggerQuickUpload("preuve_signee")}
              style={{ fontSize: 13, padding: "8px 12px" }}
            >
              Ajouter preuve
            </button>
            <button
              type="button"
              className="tagora-dark-outline-action"
              disabled={uploading}
              onClick={() => triggerQuickUpload("photo")}
              style={{ fontSize: 13, padding: "8px 12px" }}
            >
              Ajouter photo
            </button>
            <button
              type="button"
              className="tagora-dark-outline-action"
              disabled={uploading}
              onClick={() => triggerQuickUpload("autre")}
              style={{ fontSize: 13, padding: "8px 12px" }}
            >
              Ajouter autre
            </button>
          </div>

          <div className="tagora-form-grid" style={{ display: "grid", gap, marginTop: 12 }}>
            <label className="tagora-field" style={{ margin: 0 }}>
              <span className="tagora-label">Note pour le prochain ajout (optionnelle)</span>
              <input
                type="text"
                value={documentNote}
                onChange={(e) => setDocumentNote(e.target.value)}
                className="tagora-input"
                placeholder="Référence, commentaire court…"
              />
            </label>
            <label className="tagora-field" style={{ margin: 0 }}>
              <span className="tagora-label">Ajout avancé — type et fichier</span>
              <select
                className="tagora-select"
                value={documentCategory}
                onChange={(e) => setDocumentCategory(e.target.value as OperationDocumentCategory)}
              >
                {OPERATION_DOCUMENT_CATEGORIES.map((key) => (
                  <option key={key} value={key}>
                    {DOCUMENT_CATEGORY_LABELS[key]}
                  </option>
                ))}
              </select>
              <input
                ref={documentFileInputRef}
                type="file"
                accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
                onChange={handleDocumentFilePick}
                className="tagora-input"
                style={{ marginTop: 8 }}
              />
            </label>
          </div>
          <PrimaryButton
            type="button"
            onClick={() => void handleAddOperationDocument()}
            disabled={uploading || !documentFile}
          >
            {uploading ? "Envoi…" : "Ajouter le fichier sélectionné"}
          </PrimaryButton>

          <div style={{ marginTop: compact ? 10 : 14 }}>
            <div className="ui-eyebrow" style={{ fontSize: 11 }}>
              Documents enregistrés ({fileDocuments.length})
            </div>
            {loading ? (
              <div className="ui-text-muted" style={{ marginTop: 8 }}>
                Chargement…
              </div>
            ) : fileDocuments.length === 0 ? (
              <div
                className="ui-text-muted"
                style={{
                  marginTop: 10,
                  padding: "14px 16px",
                  borderRadius: 12,
                  border: "1px dashed #cbd5e1",
                  background: "#f8fafc",
                  fontSize: 13,
                }}
              >
                Aucun document pour cette opération. Utilisez un bouton ci-dessus pour en ajouter.
              </div>
            ) : (
              <ul
                style={{
                  listStyle: "none",
                  margin: "10px 0 0",
                  padding: 0,
                  display: "grid",
                  gap: 10,
                }}
              >
                {fileDocuments.map((doc) => (
                  <li
                    key={doc.id}
                    style={{
                      display: "grid",
                      gap: 8,
                      padding: "12px 14px",
                      borderRadius: 12,
                      border: "1px solid #e2e8f0",
                      background: "#fff",
                      boxShadow: "0 1px 3px rgba(15, 41, 72, 0.04)",
                    }}
                  >
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                      {renderDocumentBadge(doc)}
                      <span className="ui-text-muted" style={{ fontSize: 12 }}>
                        {formatProofDate(doc.date_heure)}
                      </span>
                    </div>
                    <div style={{ fontSize: 13, wordBreak: "break-word", color: "#334155" }}>
                      {doc.nom}
                    </div>
                    <div className="ui-text-muted" style={{ fontSize: 12 }}>
                      {documentCategoryLabel(doc.categorie)} · Ajouté par {shortUserRef(doc.cree_par)}
                      {doc.commentaire ? (
                        <>
                          {" "}
                          · {doc.commentaire}
                        </>
                      ) : null}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      <a
                        href={doc.url_fichier}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="tagora-dark-action"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          padding: "8px 14px",
                          borderRadius: 10,
                          fontSize: 13,
                          fontWeight: 700,
                          textDecoration: "none",
                        }}
                      >
                        Voir
                      </a>
                      <a
                        href={doc.url_fichier}
                        target="_blank"
                        rel="noopener noreferrer"
                        download={doc.nom || undefined}
                        className="tagora-dark-outline-action"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          padding: "8px 14px",
                          borderRadius: 10,
                          fontSize: 13,
                          fontWeight: 700,
                          textDecoration: "none",
                        }}
                      >
                        Télécharger
                      </a>
                      {canDeleteDoc(doc) ? (
                        <button
                          type="button"
                          className="tagora-btn-danger"
                          disabled={deletingId === doc.id || uploading}
                          onClick={() => void handleDeleteDocument(doc)}
                          style={{
                            padding: "8px 14px",
                            borderRadius: 10,
                            fontSize: 13,
                            fontWeight: 700,
                          }}
                        >
                          {deletingId === doc.id ? "Suppression…" : "Supprimer"}
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {feedback ? <div className="ui-text-muted" style={{ marginTop: 8 }}>{feedback}</div> : null}
        </AppCard>
      ) : null}

      <AppCard className={compact ? "ui-stack-xs" : "ui-stack-sm"} tone={compact ? "muted" : "default"}>
        <div className="ui-eyebrow">
          {showOperationDocuments ? "Notes et preuves terrain" : titre}
        </div>
        <FormField label="Commentaire optionnel">
          <input
            type="text"
            value={commentaire}
            onChange={(event) => setCommentaire(event.target.value)}
            placeholder={commentairePlaceholder}
            className="tagora-input"
          />
        </FormField>
        <div style={{ display: "flex", gap: compact ? 8 : 10, flexWrap: "wrap" }}>
          <PrimaryButton type="button" onClick={saveTextNote} disabled={uploading}>
            Enregistrer une note
          </PrimaryButton>
        </div>
        {!showOperationDocuments ? (
          <FormField label="1) Ajouter un document">
            <input
              type="file"
              accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
              onChange={handleLegacyDocument}
              className="tagora-input"
            />
          </FormField>
        ) : null}
        <AppCard tone="muted" className={compact ? "ui-stack-xs" : "ui-stack-sm"}>
          <div className="ui-eyebrow">{showOperationDocuments ? "1) Enregistrer un vocal" : "2) Enregistrer un vocal"}</div>
          <VoiceCaptureStatus
            phase={voicePhase}
            elapsedSeconds={voiceElapsedSeconds}
            errorMessage={voiceError}
            hasCapture={Boolean(audioBlob) || voicePhase === "stopped" || voicePhase === "saving" || voicePhase === "saved"}
            onStop={stopVoiceRecording}
          />
          <div
            style={{
              display: "flex",
              gap: compact ? 8 : 10,
              flexWrap: "wrap",
              position: "relative",
              zIndex: 20,
              pointerEvents: "auto",
              touchAction: "manipulation",
              padding: compact ? 0 : 4,
              borderRadius: 10,
            }}
          >
            <button
              type="button"
              onPointerUp={(event) => {
                event.preventDefault();
                void startVoiceRecording();
              }}
              disabled={!recordingSupported || isRecording || voiceOpening || uploading || voicePhase === "saving"}
              style={{
                appearance: "none",
                WebkitAppearance: "none",
                pointerEvents: "auto",
                position: "relative",
                zIndex: 30,
                minHeight: 48,
                padding: "12px 16px",
                border: "1px solid #94a3b8",
                background: "#e2e8f0",
                borderRadius: 10,
                cursor: "pointer",
              }}
            >
              Demarrer
            </button>
            <SecondaryButton type="button" onClick={stopVoiceRecording} disabled={!isRecording}>
              Arreter
            </SecondaryButton>
            <SecondaryButton type="button" onClick={resetVoiceRecording} disabled={!audioBlob || isRecording || voicePhase === "saving"}>
              Recommencer
            </SecondaryButton>
            <PrimaryButton type="button" onClick={() => void saveVoiceRecording()} disabled={!audioBlob || uploading || voicePhase === "saving" || voicePhase === "saved"}>
              Confirmer
            </PrimaryButton>
          </div>
          {audioPreviewUrl ? <audio controls src={audioPreviewUrl} style={{ width: "100%" }} /> : null}
          {!recordingSupported ? (
            <div className="ui-text-muted">Micro non supporte sur ce navigateur.</div>
          ) : null}
        </AppCard>
        <AppCard tone="muted" className={compact ? "ui-stack-xs" : "ui-stack-sm"}>
          <div className="ui-eyebrow">{showOperationDocuments ? "2) Signature client" : "3) Signature client"}</div>
          <canvas
            ref={signatureCanvasRef}
            width={760}
            height={compact ? 170 : 220}
            onPointerDown={startSignature}
            onPointerMove={moveSignature}
            onPointerUp={endSignature}
            onPointerLeave={endSignature}
            style={{
              width: "100%",
              maxWidth: "100%",
              height: compact ? 170 : 220,
              border: "1px solid #cbd5e1",
              borderRadius: 12,
              background: "#fff",
              touchAction: "none",
            }}
          />
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <SecondaryButton type="button" onClick={clearSignature}>
              Effacer
            </SecondaryButton>
            <PrimaryButton type="button" onClick={saveSignature} disabled={!hasSignature || uploading}>
              Confirmer
            </PrimaryButton>
          </div>
        </AppCard>
        <div className="ui-text-muted">
          Vocal: {hasVoiceProof ? "Oui" : "Non"} • Signature: {hasSignatureProof ? "Oui" : "Non"}
        </div>
        {!showOperationDocuments && feedback ? (
          <div className="ui-text-muted">{feedback}</div>
        ) : null}
      </AppCard>

      <AppCard className={compact ? "ui-stack-xs" : "ui-stack-sm"} tone={compact ? "muted" : "default"}>
        <div className="ui-eyebrow">
          {showOperationDocuments ? "Autres preuves (vocal, signature, note)" : "Preuves existantes"}
        </div>
        {loading ? (
          <div className="ui-text-muted">Chargement...</div>
        ) : (showOperationDocuments ? otherProofs : proofs).length === 0 ? (
          <div className="ui-text-muted">Aucune preuve.</div>
        ) : (
          <div className="ui-stack-sm">
            {(showOperationDocuments ? otherProofs : proofs).map((proof) => (
              <AppCard key={proof.id} tone="muted" className="ui-stack-xs">
                <div className="ui-eyebrow">
                  {proof.type_preuve} • {proof.categorie || "-"}
                </div>
                <div style={{ fontWeight: 600, wordBreak: "break-word" }}>{proof.nom}</div>
                <div className="ui-text-muted">{formatProofDate(proof.date_heure)}</div>
                {renderProofPreview(proof)}
              </AppCard>
            ))}
          </div>
        )}
      </AppCard>
    </div>
  );
}
