export type VoiceCapturePhase =
  | "ready"
  | "recording"
  | "stopped"
  | "saving"
  | "saved"
  | "error";

export type VoiceCaptureView = {
  label: string;
  detail: string | null;
  timer: string;
  showBeacon: boolean;
  showProgress: boolean;
  live: boolean;
};

export function formatVoiceDuration(totalSeconds: number) {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function elapsedSecondsSince(startedAtMs: number, nowMs: number) {
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(nowMs) || nowMs < startedAtMs) return 0;
  return Math.floor((nowMs - startedAtMs) / 1000);
}

export function describeVoiceCapture(input: {
  phase: VoiceCapturePhase;
  elapsedSeconds: number;
  errorMessage?: string | null;
  hasCapture: boolean;
}): VoiceCaptureView {
  const timer = formatVoiceDuration(input.elapsedSeconds);
  const error = input.errorMessage?.trim() || null;

  if (input.phase === "recording") {
    return {
      label: "Enregistrement en cours",
      detail: null,
      timer,
      showBeacon: true,
      showProgress: false,
      live: true,
    };
  }

  if (input.phase === "saving") {
    return {
      label: "Sauvegarde en cours",
      detail: null,
      timer,
      showBeacon: false,
      showProgress: true,
      live: false,
    };
  }

  if (input.phase === "saved") {
    return {
      label: "Voix sauvegardée",
      detail: null,
      timer,
      showBeacon: false,
      showProgress: false,
      live: false,
    };
  }

  if (input.phase === "stopped" || (input.phase === "error" && input.hasCapture)) {
    return {
      label: "Enregistrement terminé",
      detail: input.phase === "error" ? error : null,
      timer,
      showBeacon: false,
      showProgress: false,
      live: false,
    };
  }

  return {
    label: "Prêt à enregistrer",
    detail: error,
    timer: "00:00",
    showBeacon: false,
    showProgress: false,
    live: false,
  };
}
