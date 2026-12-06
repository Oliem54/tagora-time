import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  describeVoiceCapture,
  elapsedSecondsSince,
  formatVoiceDuration,
} from "./voice-capture-status.shared";

describe("voice capture status", () => {
  it("formats a clock that starts at zero", () => {
    expect(formatVoiceDuration(0)).toBe("00:00");
    expect(formatVoiceDuration(9)).toBe("00:09");
    expect(formatVoiceDuration(65)).toBe("01:05");
    expect(formatVoiceDuration(Number.NaN)).toBe("00:00");
  });

  it("advances only after each full second of a real capture", () => {
    const started = 1_000;
    expect(elapsedSecondsSince(started, started)).toBe(0);
    expect(elapsedSecondsSince(started, started + 999)).toBe(0);
    expect(elapsedSecondsSince(started, started + 1000)).toBe(1);
    expect(elapsedSecondsSince(started, started + 2500)).toBe(2);
    expect(elapsedSecondsSince(started, started - 1)).toBe(0);
  });

  it("stays ready until capture has started", () => {
    const view = describeVoiceCapture({
      phase: "ready",
      elapsedSeconds: 4,
      errorMessage: "Micro bloque. Autorisez le micro dans votre navigateur.",
      hasCapture: false,
    });
    expect(view.label).toBe("Prêt à enregistrer");
    expect(view.timer).toBe("00:00");
    expect(view.showBeacon).toBe(false);
    expect(view.live).toBe(false);
    expect(view.detail).toContain("Micro bloque");
  });

  it("shows the live beacon only while recording", () => {
    const view = describeVoiceCapture({
      phase: "recording",
      elapsedSeconds: 12,
      hasCapture: false,
    });
    expect(view).toMatchObject({
      label: "Enregistrement en cours",
      timer: "00:12",
      showBeacon: true,
      live: true,
      showProgress: false,
    });
  });

  it("keeps the final duration after stop and during save", () => {
    const stopped = describeVoiceCapture({
      phase: "stopped",
      elapsedSeconds: 8,
      hasCapture: true,
    });
    const saving = describeVoiceCapture({
      phase: "saving",
      elapsedSeconds: 8,
      hasCapture: true,
    });
    expect(stopped).toMatchObject({
      label: "Enregistrement terminé",
      timer: "00:08",
      showBeacon: false,
    });
    expect(saving.label).toBe("Sauvegarde en cours");
    expect(saving.timer).toBe("00:08");
    expect(saving.showProgress).toBe(true);
    expect(saving.label).not.toBe("Voix sauvegardée");
  });

  it("confirms the save only in the saved phase and keeps a failed capture", () => {
    const saved = describeVoiceCapture({
      phase: "saved",
      elapsedSeconds: 8,
      hasCapture: true,
    });
    const failed = describeVoiceCapture({
      phase: "error",
      elapsedSeconds: 8,
      errorMessage: "Echec envoi du fichier.",
      hasCapture: true,
    });
    expect(saved).toMatchObject({ label: "Voix sauvegardée", timer: "00:08", showBeacon: false });
    expect(failed).toMatchObject({
      label: "Enregistrement terminé",
      detail: "Echec envoi du fichier.",
      timer: "00:08",
      showBeacon: false,
    });
  });

  it("keeps the live indicator out of the markup until capture really starts", () => {
    const root = process.cwd();
    const panel = readFileSync(
      join(root, "src/app/components/proofs/OperationProofsPanel.tsx"),
      "utf8"
    );
    const sheet = readFileSync(
      join(root, "src/app/components/livraisons/day-delivery/StopVoiceQuickCapture.tsx"),
      "utf8"
    );
    const upload = readFileSync(
      join(root, "src/app/components/livraisons/day-delivery/upload-operation-proof.client.ts"),
      "utf8"
    );
    const css = readFileSync(join(root, "src/app/globals.css"), "utf8");
    expect(panel).not.toContain("Tentative ouverture micro");
    expect(panel).not.toContain("Enregistrement demarre");
    expect(panel).toContain('recorder.state !== "recording"');
    expect(panel).toContain("uploadOperationProofFile");
    expect(panel).not.toContain("/api/livraisons/");
    expect(panel).not.toContain("voiceConsent");
    expect(sheet).toContain('recorder.state !== "recording"');
    expect(sheet).toContain("uploadOperationProofFile");
    expect(sheet).toContain("Micro bloque");
    expect(sheet).not.toContain("voiceConsent");
    expect(sheet).not.toContain("/api/livraisons/");
    expect(upload).toContain('fetch("/api/operation-proofs/file"');
    expect(upload).not.toContain("voiceConsent");
    expect(css).toContain(".voice-capture-status--live");
    expect(css).toContain("z-index: 1250");
    expect(css).toContain(".voice-capture-status__stop");
  });
});
