import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Demandes",
  description: "Demandes internes Tagora.",
};

export default function DirectionDemandesLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <HororaWorkspaceFrame workspace="direction" active="comptes">
      {children}
    </HororaWorkspaceFrame>
  );
}
