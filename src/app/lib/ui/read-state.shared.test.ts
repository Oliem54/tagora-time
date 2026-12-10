import { describe, expect, it } from "vitest";

import { classifyRead } from "@/app/lib/ui/read-state.shared";

describe("classifyRead", () => {
  it("does not turn a failed read into an empty result", () => {
    expect(
      classifyRead({ loading: false, denied: false, error: "Impossible de charger ce livre.", count: 0 })
    ).toBe("error");
    expect(classifyRead({ loading: false, denied: true, error: null, count: 0 })).toBe("denied");
    expect(classifyRead({ loading: false, denied: false, error: null, count: 0 })).toBe("empty");
    expect(classifyRead({ loading: false, denied: false, error: null, count: 2 })).toBe("ready");
  });
});
