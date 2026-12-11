import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Terrain direction",
  description: "Suivi terrain direction Tagora.",
};

export default function DirectionTerrainLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <HororaWorkspaceFrame workspace="direction" active="terrain">
      {children}
    </HororaWorkspaceFrame>
  );
}
