import { describe, expect, it } from "vitest";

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
});
