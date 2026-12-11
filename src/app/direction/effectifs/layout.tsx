import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Effectifs",
  description: "Horaires et effectifs TAGORA HORORA.",
};

export default function DirectionEffectifsLayout({ children }: { children: ReactNode }) {
  return (
    <HororaWorkspaceFrame workspace="direction" active="effectifs">
      {children}
    </HororaWorkspaceFrame>
  );
}
