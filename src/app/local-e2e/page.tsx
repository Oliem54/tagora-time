import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { isProcessLocalNexusFixtureEnabled } from "@/app/lib/auth/horora-local-nexus-fixture";
import LocalE2eSwitcher from "@/app/local-e2e/switcher.client";

export const dynamic = "force-dynamic";

export default async function LocalE2ePage() {
  const host = (await headers()).get("host") ?? "";
  const hostname = host.split(":")[0] ?? "";
  if (!isProcessLocalNexusFixtureEnabled(hostname)) {
    notFound();
  }
  return <LocalE2eSwitcher />;
}
