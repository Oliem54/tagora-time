export function smsLiveTransportDecision(env: {
  vercelEnv?: string | null;
  transport?: string | null;
}): { allow: boolean; reason: "sms_transport_confined" | null } {
  if (env.transport === "simulated") {
    return { allow: false, reason: "sms_transport_confined" };
  }
  if (env.vercelEnv === "preview") {
    return { allow: false, reason: "sms_transport_confined" };
  }
  return { allow: true, reason: null };
}
