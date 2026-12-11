"use client";

export type HororaActionConfirmState = {
  title: string;
  detail: string;
  confirmLabel: string;
  run: () => Promise<void>;
};

export default function HororaActionConfirm({
  request,
  busy,
  onCancel,
  onConfirm,
}: {
  request: HororaActionConfirmState | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!request) return null;

  return (
    <section className="horora-action-confirm" role="region" aria-label={request.title}>
      <h2>{request.title}</h2>
      <p>{request.detail}</p>
      <div>
        <button type="button" onClick={onCancel} disabled={busy}>
          Retour
        </button>
        <button type="button" onClick={onConfirm} disabled={busy}>
          {busy ? "En cours..." : request.confirmLabel}
        </button>
      </div>
    </section>
  );
}
