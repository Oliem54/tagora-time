import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Suivi des heures",
  description: "Suivi des heures par compagnie Tagora.",
};

export default function DirectionTempsTitanLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <HororaWorkspaceFrame workspace="direction" active="journalCouts">
      {children}
    </HororaWorkspaceFrame>
  );
}
