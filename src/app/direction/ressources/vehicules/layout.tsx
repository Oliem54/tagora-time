import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Vehicules",
  description: "Gestion des vehicules Tagora.",
};

export default function DirectionRessourcesVehiculesLayout({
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
