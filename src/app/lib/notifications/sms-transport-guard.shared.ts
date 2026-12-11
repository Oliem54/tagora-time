import { isHororaProductionRuntime } from "@/app/lib/supabase/supabase-host.shared";

export function smsLiveTransportDecision(env: {
  vercelEnv?: string | null;
  vercelProjectId?: string | null;
  transport?: string | null;
}): { allow: boolean; reason: "sms_transport_confined" | null } {
  if (env.transport === "simulated") {
    return { allow: false, reason: "sms_transport_confined" };
  }
  if (
    !isHororaProductionRuntime({
      VERCEL_ENV: env.vercelEnv ?? undefined,
      VERCEL_PROJECT_ID: env.vercelProjectId ?? undefined,
    })
  ) {
    return { allow: false, reason: "sms_transport_confined" };
  }
  return { allow: true, reason: null };
}
