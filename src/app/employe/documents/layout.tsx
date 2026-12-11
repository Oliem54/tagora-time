import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Interventions employe",
  description: "Interventions employe Tagora.",
};

export default function EmployeDocumentsLayout({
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
