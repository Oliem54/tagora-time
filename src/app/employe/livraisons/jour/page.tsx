"use client";

import { useSearchParams } from "next/navigation";
import DayOperationsView from "@/app/components/livraisons/DayOperationsView";
import { dayOperationModeFromParam } from "@/app/lib/livraisons/operation-route.shared";

export default function EmployeLivraisonsJourPage() {
  const view = useSearchParams().get("view");
  return <DayOperationsView area="employe" operationMode={dayOperationModeFromParam(view)} />;
}
