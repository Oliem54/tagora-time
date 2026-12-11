"use client";

import { Suspense, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import HororaAppShell from "@/app/components/horora/HororaAppShell";
import type { HororaNavId, HororaWorkspace } from "@/app/components/horora/horora-nav";

export default function HororaWorkspaceFrame({
  workspace,
  active,
  children,
}: {
  workspace: HororaWorkspace;
  active: HororaNavId;
  children: ReactNode;
}) {
  return (
    <HororaAppShell workspace={workspace} active={active} hideWorkspaceHeader>
      {children}
    </HororaAppShell>
  );
}

function EmployeeOperationsFrameInner({ children }: { children: ReactNode }) {
  const view = useSearchParams().get("view");
  return (
    <HororaWorkspaceFrame
      workspace="employe"
      active={view === "ramassages" ? "ramassages" : "livraisons"}
    >
      {children}
    </HororaWorkspaceFrame>
  );
}

export function EmployeeOperationsFrame({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <HororaWorkspaceFrame workspace="employe" active="livraisons">
          {children}
        </HororaWorkspaceFrame>
      }
    >
      <EmployeeOperationsFrameInner>{children}</EmployeeOperationsFrameInner>
    </Suspense>
  );
}
