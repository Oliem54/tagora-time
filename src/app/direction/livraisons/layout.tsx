import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";
import "../livraison-ramassage-ui.css";

export const metadata: Metadata = {
  title: "Livraison & ramassage direction",
  description: "Suivi des livraisons et ramassages direction Tagora.",
};

export default function DirectionLivraisonsLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <HororaWorkspaceFrame workspace="direction" active="livraisons">
      {children}
    </HororaWorkspaceFrame>
  );
}
