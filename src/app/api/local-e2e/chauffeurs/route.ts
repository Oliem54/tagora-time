import { NextRequest } from "next/server";
import { localE2eChauffeurs } from "@/app/lib/auth/local-e2e-respond.server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const local = await localE2eChauffeurs(req);
  if (local) return local;
  return new Response(null, { status: 404 });
}
