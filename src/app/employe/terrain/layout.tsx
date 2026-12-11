import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Terrain employe",
  description: "Terrain employe Tagora.",
};

export default function EmployeTerrainLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <HororaWorkspaceFrame workspace="employe" active="terrain">
      {children}
    </HororaWorkspaceFrame>
  );
}
