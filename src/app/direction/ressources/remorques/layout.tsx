import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Remorques",
  description: "Gestion des remorques Tagora.",
};

export default function DirectionRessourcesRemorquesLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <HororaWorkspaceFrame workspace="direction" active="vehicules">
      {children}
    </HororaWorkspaceFrame>
  );
}
