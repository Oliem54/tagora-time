import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Disponibilités",
  description: "Disponibilités et blocages TAGORA HORORA.",
};

export default function DirectionDisponibilitesLayout({ children }: { children: ReactNode }) {
  return (
    <HororaWorkspaceFrame workspace="direction" active="effectifs">
      {children}
    </HororaWorkspaceFrame>
  );
}
