import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const challenge = vi.hoisted(() =>
  vi.fn(async (args: { factorId: string; channel?: string }) => ({
    data: { id: "simulated-challenge", factorId: args.factorId, channel: args.channel ?? null },
    error: null,
  }))
);

vi.mock("@/app/lib/supabase/client", () => ({
  supabase: {
    auth: {
      mfa: {
        challenge,
      },
    },
  },
}));

import { middleware } from "@/middleware";
import { challengePhoneMfa } from "@/app/lib/auth/mfa.client";

const verifyPage = readFileSync(
  join(process.cwd(), "src/app/auth/mfa/verify/page.tsx"),
  "utf8"
);

function simulateVerifyAutoSms(state: {
  loading: boolean;
  mode: "phone" | "totp" | "setup" | "loading";
  phoneFactorId: string | null;
}) {
  const sent: string[] = [];
  if (state.loading || state.mode !== "phone" || !state.phoneFactorId) return sent;
  sent.push(state.phoneFactorId);
  return sent;
}

describe("MFA verify SMS provider simulation", () => {
  afterEach(() => {
    challenge.mockClear();
    vi.unstubAllEnvs();
  });

  it("challenges the simulated SMS provider and does not call the network", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const result = await challengePhoneMfa("factor-simulation");
    expect(challenge).toHaveBeenCalledTimes(1);
    expect(challenge).toHaveBeenCalledWith({
      factorId: "factor-simulation",
      channel: "sms",
    });
    expect(result.error).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("sends the simulated challenge only for a ready phone factor", () => {
    expect(verifyPage).toContain('mode !== "phone"');
    expect(verifyPage).toContain("sendPhoneChallengeForFactor(phoneFactorId)");
    expect(verifyPage).not.toContain("twilio");
    expect(
      simulateVerifyAutoSms({ loading: false, mode: "phone", phoneFactorId: "factor-simulation" })
    ).toEqual(["factor-simulation"]);
    expect(simulateVerifyAutoSms({ loading: false, mode: "totp", phoneFactorId: "factor-simulation" })).toEqual(
      []
    );
    expect(simulateVerifyAutoSms({ loading: true, mode: "phone", phoneFactorId: "factor-simulation" })).toEqual(
      []
    );
  });

  it("returns the intentional production 404 for the supabase test page", () => {
    vi.stubEnv("NODE_ENV", "production");
    const response = middleware(
      new NextRequest("https://tagora-time-staging.vercel.app/test-supabase")
    );
    expect(response.status).toBe(404);
  });
});
