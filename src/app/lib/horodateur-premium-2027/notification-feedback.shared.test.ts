import { describe, expect, it } from "vitest";

import {
  centerLoadFeedback,
  centerSaveConfirmation,
  centerTransportError,
  smsReplyFeedback,
  smsReplyPending,
} from "@/app/lib/horodateur-premium-2027/notification-feedback.shared";

describe("notification feedback", () => {
  it("keeps an SMS reply retryable when the network fails", () => {
    expect(smsReplyPending()).toMatchObject({ phase: "pending", done: false });
    expect(smsReplyFeedback({ networkError: true, ok: false, body: null })).toEqual({
      phase: "retry",
      message:
        "La connexion a été interrompue. La réponse n'a pas été enregistrée. Vous pouvez réessayer.",
      done: false,
      href: null,
    });
  });

  it("records a declaration without treating it as an approved punch", () => {
    const saved = smsReplyFeedback({
      networkError: false,
      ok: true,
      body: { message: "Déclaration enregistrée." },
    });
    expect(saved).toMatchObject({ phase: "saved", done: true, href: null });
  });

  it("keeps the save confirmation after a successful center reload", () => {
    const confirmation = centerSaveConfirmation();
    expect(
      centerLoadFeedback({
        ok: true,
        configPresent: true,
        persisted: true,
        error: null,
        keepMessage: confirmation,
      }).message
    ).toBe(confirmation);
    expect(centerTransportError().phase).toBe("error");
    expect(
      centerLoadFeedback({
        ok: false,
        configPresent: false,
        persisted: false,
        error: "Accès refusé.",
      }).message
    ).toBe("Accès refusé.");
  });
});
