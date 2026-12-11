import type { Metadata } from "next";
import type { ReactNode } from "react";
import HororaWorkspaceFrame from "@/app/components/horora/HororaWorkspaceFrame";

export const metadata: Metadata = {
  title: "Profil employe",
  description: "Profil et securite employe Tagora.",
};

export default function EmployeProfilLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <HororaWorkspaceFrame workspace="employe" active="profil">
      {children}
    </HororaWorkspaceFrame>
  );
}
