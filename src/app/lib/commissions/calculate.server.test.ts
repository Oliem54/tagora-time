import { describe, expect, it } from "vitest";

import { calculateRuleCommission } from "@/app/lib/commissions/calculate.server";

describe("commission tiers", () => {
  it("adds every reached tier and leaves the formula unchanged", () => {
    const amount = calculateRuleCommission(
      {
        rule_type: "tier_bonus",
        fixed_amount: null,
        percentage_rate: null,
        tier_config: [
          { threshold: 100, bonus_amount: 25 },
          { threshold: 0, bonus_amount: 10 },
        ],
        achievement_bonus_amount: null,
        is_active: true,
      },
      150,
      false
    );
    expect(amount).toBe(35);
  });
});
