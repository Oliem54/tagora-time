import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Mon horaire",
  description: "Horaire et demandes de l'employé TAGORA HORORA.",
};

export default function EmployeEffectifsLayout({ children }: { children: ReactNode }) {
  return (
    <HororaWorkspaceFrame workspace="employe" active="effectifs">
      {children}
    </HororaWorkspaceFrame>
  );
}
