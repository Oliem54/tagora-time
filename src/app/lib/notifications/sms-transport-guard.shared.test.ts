import { describe, expect, it } from "vitest";

import { HORORA_STAGING_VERCEL_PROJECT_ID } from "@/app/lib/supabase/supabase-host.shared";
import { smsLiveTransportDecision } from "@/app/lib/notifications/sms-transport-guard.shared";

describe("sms live transport confinement", () => {
  it("blocks Staging preview and an explicit simulated transport", () => {
    expect(smsLiveTransportDecision({ vercelEnv: "preview" })).toEqual({
      allow: false,
      reason: "sms_transport_confined",
    });
    expect(smsLiveTransportDecision({ vercelEnv: "production", transport: "simulated" })).toEqual({
      allow: false,
      reason: "sms_transport_confined",
    });
  });

  it("leaves Production transport available when it is not simulated", () => {
    expect(smsLiveTransportDecision({ vercelEnv: "production" })).toEqual({
      allow: true,
      reason: null,
    });
  });

  it("keeps the staging project from sending live SMS", () => {
    expect(
      smsLiveTransportDecision({
        vercelEnv: "production",
        vercelProjectId: HORORA_STAGING_VERCEL_PROJECT_ID,
      })
    ).toEqual({
      allow: false,
      reason: "sms_transport_confined",
    });
  });
});
