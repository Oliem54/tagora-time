import { describe, expect, it } from "vitest";

import {
  officialShiftStatusLabel,
  rowBelongsToSupervisionSpace,
} from "@/app/lib/horodateur-v1/supervision-space.shared";

describe("horodateur supervision spaces", () => {
  it("keeps a working employee in service even when a decision is also pending", () => {
    expect(
      rowBelongsToSupervisionSpace({ space: "service", working: true, needsAttention: true })
    ).toBe(true);
    expect(
      rowBelongsToSupervisionSpace({ space: "review", working: true, needsAttention: true })
    ).toBe(true);
    expect(
      rowBelongsToSupervisionSpace({ space: "history", working: true, needsAttention: true })
    ).toBe(false);
  });

  it("places a finished quiet shift in history", () => {
    expect(
      rowBelongsToSupervisionSpace({ space: "history", working: false, needsAttention: false })
    ).toBe(true);
    expect(
      rowBelongsToSupervisionSpace({ space: "service", working: false, needsAttention: false })
    ).toBe(false);
  });

  it("does not show an internal shift status to the reader", () => {
    expect(officialShiftStatusLabel("en_attente")).toBe("Total officiel en attente de clôture");
    expect(officialShiftStatusLabel("AUTO_MISSING_EXPECTED_PUNCH")).toBe("Statut du quart enregistré");
  });
});
