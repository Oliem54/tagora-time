import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Sorties terrain",
  description: "Suivi des sorties terrain Tagora.",
};

export default function DirectionSortiesTerrainLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <HororaWorkspaceFrame workspace="direction" active="sorties">
      {children}
    </HororaWorkspaceFrame>
  );
}
