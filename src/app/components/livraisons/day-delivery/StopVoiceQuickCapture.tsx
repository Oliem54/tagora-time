"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import VoiceCaptureStatus from "@/app/components/livraisons/day-delivery/VoiceCaptureStatus";
import {
  uploadOperationProofFile,
  type OperationProofModuleSource,
} from "@/app/components/livraisons/day-delivery/upload-operation-proof.client";
import {
  elapsedSecondsSince,
  type VoiceCapturePhase,
} from "@/app/lib/livraisons/voice-capture-status.shared";

type Props = {
  open: boolean;
  onClose: () => void;
  sourceId: number;
  moduleSource: OperationProofModuleSource;
  clientLabel: string;
  onSaved?: () => void;
};

const MICRO_BLOCKED_MESSAGE =
  "Micro bloque. Autorisez le micro dans votre navigateur pour enregistrer une preuve vocale.";

export default function StopVoiceQuickCapture({
  open,
  onClose,
  sourceId,
  moduleSource,
  clientLabel,
  onSaved,
}: Props) {
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const voiceStartedAtRef = useRef<number | null>(null);

  const [recordingSupported, setRecordingSupported] = useState(false);
  const [voiceOpening, setVoiceOpening] = useState(false);
  const [voicePhase, setVoicePhase] = useState<VoiceCapturePhase>("ready");
  const [voiceElapsedSeconds, setVoiceElapsedSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState("");
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const clearAudio = useCallback(() => {
    if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    setAudioPreviewUrl(null);
    setAudioBlob(null);
    voiceStartedAtRef.current = null;
    setVoiceElapsedSeconds(0);
    setVoiceError("");
    setVoicePhase("ready");
  }, [audioPreviewUrl]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setRecordingSupported(
        typeof window !== "undefined"
          && typeof navigator !== "undefined"
          && typeof navigator.mediaDevices?.getUserMedia === "function"
          && typeof window.MediaRecorder !== "undefined"
      );
    }, 0);
    return () => window.clearTimeout(timer);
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
    if (open) return;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state === "recording") {
      recorder.stop();
    }
    activeStreamRef.current?.getTracks().forEach((track) => track.stop());
    activeStreamRef.current = null;
    clearAudio();
    setUploading(false);
  }, [clearAudio, open]);

  const startRecording = async () => {
    if (!recordingSupported) {
      setVoicePhase("ready");
      setVoiceError("Micro non supporte sur ce navigateur.");
      return;
    }
    if (voicePhase === "recording" || voiceOpening) return;

    setVoiceOpening(true);
    setVoiceError("");
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      activeStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        setAudioBlob(blob);
        setAudioPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return URL.createObjectURL(blob);
        });
        stream?.getTracks().forEach((track) => track.stop());
        activeStreamRef.current = null;
        setVoicePhase((current) => (current === "saving" || current === "saved" ? current : "stopped"));
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      if (recorder.state !== "recording") {
        stream.getTracks().forEach((track) => track.stop());
        activeStreamRef.current = null;
        setVoicePhase("ready");
        setVoiceError("Le micro n'a pas demarre.");
        return;
      }
      voiceStartedAtRef.current = Date.now();
      setVoiceElapsedSeconds(0);
      setVoicePhase("recording");
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      activeStreamRef.current = null;
      const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      const errorName = error instanceof Error ? error.name.toLowerCase() : "";
      setVoicePhase("ready");
      if (message.includes("not found") || errorName.includes("notfound")) {
        setVoiceError("Aucun micro detecte sur cet appareil.");
        return;
      }
      setVoiceError(MICRO_BLOCKED_MESSAGE);
    } finally {
      setVoiceOpening(false);
    }
  };

  const stopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "recording") return;
    recorder.stop();
  };

  const handleDelete = () => {
    clearAudio();
  };

  const handleRestart = async () => {
    clearAudio();
    await startRecording();
  };

  const handleSave = async () => {
    if (!audioBlob || voicePhase === "saving" || voicePhase === "saved") return;
    setUploading(true);
    setVoiceError("");
    setVoicePhase("saving");
    const file = new File([audioBlob], `preuve-vocale-${Date.now()}.webm`, {
      type: audioBlob.type || "audio/webm",
    });
    const categorie =
      moduleSource === "ramassage" ? "preuve_ramassage" : "preuve_livraison";
    const result = await uploadOperationProofFile({
      moduleSource,
      sourceId,
      typePreuve: "voice",
      file,
      categorie,
      commentaire: `Preuve vocale — ${clientLabel}`,
    });
    setUploading(false);
    if (!result.ok) {
      setVoicePhase("error");
      setVoiceError(result.message);
      return;
    }
    setVoicePhase("saved");
    onSaved?.();
  };

  if (!open) return null;

  const hasCapture = Boolean(audioBlob) || voicePhase === "stopped" || voicePhase === "saving" || voicePhase === "saved";

  return (
    <div className="day-delivery-signature-sheet day-delivery-voice-sheet" role="dialog" aria-modal="true">
      <button
        type="button"
        className="day-delivery-signature-sheet__backdrop"
        aria-label="Fermer"
        onClick={onClose}
      />
      <div className="day-delivery-signature-sheet__panel">
        <div className="day-delivery-signature-sheet__head">
          <div>
            <strong>Preuve vocale</strong>
            <span className="ui-text-muted">{clientLabel}</span>
          </div>
          <button type="button" className="tagora-dark-outline-action day-delivery-voice-sheet__close" onClick={onClose}>
            Fermer
          </button>
        </div>

        <VoiceCaptureStatus
          phase={voicePhase}
          elapsedSeconds={voiceElapsedSeconds}
          errorMessage={voiceError}
          hasCapture={hasCapture}
          onStop={stopRecording}
        />

        {voicePhase !== "recording" && audioPreviewUrl ? (
          <div className="day-delivery-voice-sheet__listen">
            <span className="day-delivery-voice-sheet__listen-label">Ecouter</span>
            <audio controls src={audioPreviewUrl} className="day-delivery-voice-sheet__player" />
          </div>
        ) : null}

        <div className="day-delivery-voice-sheet__actions">
          {voicePhase === "ready" || (voicePhase === "error" && !audioBlob) ? (
            <button
              type="button"
              className="tagora-dark-action day-delivery-voice-sheet__btn"
              onClick={() => void startRecording()}
              disabled={uploading || voiceOpening || !recordingSupported}
            >
              Demarrer
            </button>
          ) : null}

          {voicePhase === "recording" ? (
            <button
              type="button"
              className="tagora-dark-action day-delivery-voice-sheet__btn day-delivery-voice-sheet__btn--stop"
              onClick={stopRecording}
            >
              Arreter
            </button>
          ) : null}

          {audioBlob && voicePhase !== "recording" ? (
            <>
              <button
                type="button"
                className="tagora-dark-outline-action day-delivery-voice-sheet__btn"
                onClick={handleDelete}
                disabled={uploading || voicePhase === "saving"}
              >
                Supprimer
              </button>
              <button
                type="button"
                className="tagora-dark-outline-action day-delivery-voice-sheet__btn"
                onClick={() => void handleRestart()}
                disabled={uploading || voicePhase === "saving"}
              >
                Recommencer
              </button>
              <button
                type="button"
                className="tagora-dark-action day-delivery-voice-sheet__btn"
                onClick={() => void handleSave()}
                disabled={uploading || voicePhase === "saving" || voicePhase === "saved"}
              >
                Confirmer
              </button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
