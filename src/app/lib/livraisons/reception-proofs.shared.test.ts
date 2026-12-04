import { describe, expect, it } from "vitest";

import {
  assessReceptionProofs,
  getReceptionProofBlockMessage,
} from "./reception-proofs.shared";

describe("reception proof closure", () => {
  it("refuses closure when either proof is missing", () => {
    expect(assessReceptionProofs([]).isComplete).toBe(false);
    expect(assessReceptionProofs([{ type_preuve: "signature" }]).isComplete).toBe(false);
    expect(assessReceptionProofs([{ type_preuve: "voice" }]).isComplete).toBe(false);
  });

  it("accepts closure only when signature and voice are both present", () => {
    const assessment = assessReceptionProofs([
      { type_preuve: "signature" },
      { type_preuve: "voice" },
    ]);

    expect(assessment).toEqual({
      hasSignature: true,
      hasVoiceConfirmation: true,
      isComplete: true,
    });
    expect(getReceptionProofBlockMessage("livraison")).toContain("Signature manuscrite requise");
    expect(getReceptionProofBlockMessage("livraison")).toContain("Confirmation vocale requise");
  });
});
