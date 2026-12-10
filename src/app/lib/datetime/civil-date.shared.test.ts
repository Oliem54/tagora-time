import { describe, expect, it } from "vitest";

import { civilDateIso, firstCivilDayOfMonthIso } from "@/app/lib/datetime/civil-date.shared";

describe("company civil date", () => {
  it("keeps the Montreal evening on the same civil day", () => {
    const evening = new Date("2026-12-10T02:30:00.000Z");
    expect(civilDateIso(evening)).toBe("2026-12-09");
    expect(firstCivilDayOfMonthIso(evening)).toBe("2026-12-01");
  });

  it("moves to the next civil day after midnight in Montreal", () => {
    expect(civilDateIso(new Date("2026-12-10T05:00:00.000Z"))).toBe("2026-12-10");
  });
});
