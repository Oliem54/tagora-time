export type EmployeeOperationView = "livraisons" | "ramassages";
export type DayOperationMode = "livraison" | "ramassage";

export function employeeOperationViewFromParam(
  value: string | null | undefined
): EmployeeOperationView {
  return value === "ramassages" || value === "ramassage" ? "ramassages" : "livraisons";
}

export function dayOperationModeFromParam(value: string | null | undefined): DayOperationMode {
  return employeeOperationViewFromParam(value) === "ramassages" ? "ramassage" : "livraison";
}

export function employeeOperationsListHref(view: EmployeeOperationView) {
  return view === "ramassages" ? "/employe/livraisons?view=ramassages" : "/employe/livraisons";
}

export function employeeOperationsDayHref(dateIso: string, view: EmployeeOperationView) {
  const params = new URLSearchParams({ date: dateIso });
  if (view === "ramassages") params.set("view", "ramassages");
  return `/employe/livraisons/jour?${params.toString()}`;
}
