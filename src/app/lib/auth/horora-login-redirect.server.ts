import { headers } from "next/headers";
import {
  hororaLoginLocationForDecision,
  resolveHororaNexusLoginTarget,
} from "@/app/lib/canonical-domains";

export async function resolveCurrentHororaLoginUrl(): Promise<string> {
  const headerStore = await headers();
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  return hororaLoginLocationForDecision(
    resolveHororaNexusLoginTarget({
      hostname: host,
      vercelEnv: process.env.VERCEL_ENV,
      vercelProjectId: process.env.VERCEL_PROJECT_ID,
      supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
      supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      nexusIssuer: process.env.NEXUS_HANDOFF_ISSUER,
      nexusJwksUrl: process.env.NEXUS_HANDOFF_JWKS_URL,
    })
  );
}
