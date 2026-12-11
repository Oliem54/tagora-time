import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Mon livre de ventes",
  description: "Vos objectifs et commissions personnelles, en lecture seule.",
};

export default function EmployeMonLivreLayout({ children }: { children: ReactNode }) {
  return (
    <HororaWorkspaceFrame workspace="employe" active="livre">
      {children}
    </HororaWorkspaceFrame>
  );
}
