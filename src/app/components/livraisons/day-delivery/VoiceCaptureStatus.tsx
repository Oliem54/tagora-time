"use client";

import {
  describeVoiceCapture,
  type VoiceCapturePhase,
} from "@/app/lib/livraisons/voice-capture-status.shared";

type Props = {
  phase: VoiceCapturePhase;
  elapsedSeconds: number;
  errorMessage?: string | null;
  hasCapture: boolean;
  onStop?: () => void;
};

export default function VoiceCaptureStatus({
  phase,
  elapsedSeconds,
  errorMessage,
  hasCapture,
  onStop,
}: Props) {
  const view = describeVoiceCapture({
    phase,
    elapsedSeconds,
    errorMessage,
    hasCapture,
  });

  return (
    <div
      className={
        view.live
          ? "voice-capture-status voice-capture-status--live"
          : "voice-capture-status"
      }
      role="status"
      aria-live="polite"
    >
      <div className="voice-capture-status__row">
        {view.showBeacon ? <span className="voice-capture-status__beacon" aria-hidden="true" /> : null}
        <div className="voice-capture-status__copy">
          <strong>{view.label}</strong>
          {view.detail ? <span className="voice-capture-status__detail">{view.detail}</span> : null}
        </div>
        <span className="voice-capture-status__timer">{view.timer}</span>
      </div>
      {view.showProgress ? <span className="voice-capture-status__progress" aria-hidden="true" /> : null}
      {view.live && onStop ? (
        <button type="button" className="voice-capture-status__stop" onClick={onStop}>
          Arrêter
        </button>
      ) : null}
    </div>
  );
}
