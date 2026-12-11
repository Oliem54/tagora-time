import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Dossiers employe",
  description: "Dossiers employe Tagora.",
};

export default function EmployeDossiersLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <HororaWorkspaceFrame workspace="employe" active="documents">
      {children}
    </HororaWorkspaceFrame>
  );
}
