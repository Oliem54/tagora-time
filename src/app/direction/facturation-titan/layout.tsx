import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Refacturation intercompagnies",
  description: "Refacturation intercompagnies Oliem / Titan Tagora.",
};

export default function DirectionFacturationTitanLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <HororaWorkspaceFrame workspace="direction" active="facturation">
      {children}
    </HororaWorkspaceFrame>
  );
}
