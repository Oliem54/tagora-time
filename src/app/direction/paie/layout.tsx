import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Paie direction",
  description: "Paie direction Tagora.",
};

export default function DirectionPaieLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <HororaWorkspaceFrame workspace="direction" active="paie">
      {children}
    </HororaWorkspaceFrame>
  );
}
