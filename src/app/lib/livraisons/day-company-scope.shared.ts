export function plannedDeliveryCompanies(allowedCompanies: readonly string[]) {
  return [...new Set(allowedCompanies.map((company) => company.trim()).filter(Boolean))];
}

export function gpsBaseLookupOr(allowedCompanies: readonly string[]) {
  const companies = plannedDeliveryCompanies(allowedCompanies);
  const companyClauses = companies.map((company) => `company_context.eq.${company}`);
  return [...companyClauses, "type_base.eq.bureau", "type_base.eq.siege"].join(",");
}

export function canUseNamedOriginFallback(allowedCompanies: readonly string[]) {
  const companies = plannedDeliveryCompanies(allowedCompanies);
  return companies.length === 0 || companies.includes("oliem_solutions");
}

export type DeliveryCompanyScope = "active_company" | "other_company" | "unscoped";

type ScopedStop = {
  id: number;
  company_context?: string | null;
  ordre_arret?: number | null;
  heure_prevue?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
};

export function classifyDeliveryCompanyScope(
  companyContext: string | null | undefined,
  allowedCompanies: readonly string[]
): DeliveryCompanyScope {
  const company = String(companyContext ?? "").trim();
  if (!company) return "unscoped";
  const allowed = plannedDeliveryCompanies(allowedCompanies);
  if (allowed.length === 0 || allowed.includes(company)) return "active_company";
  return "other_company";
}

/**
 * Visible day stops are the active company only.
 * An empty company is not rewritten and is not treated as Oliem Solutions.
 * Missing coordinates do not remove a stop that belongs to the active company.
 */
export function selectActiveCompanyDayStops<T extends ScopedStop>(
  stops: readonly T[],
  allowedCompanies: readonly string[]
): T[] {
  return stops
    .filter(
      (stop) => classifyDeliveryCompanyScope(stop.company_context, allowedCompanies) === "active_company"
    )
    .slice()
    .sort((left, right) => {
      const order = Number(left.ordre_arret ?? 0) - Number(right.ordre_arret ?? 0);
      if (order !== 0) return order;
      const time = String(left.heure_prevue ?? "").localeCompare(String(right.heure_prevue ?? ""));
      if (time !== 0) return time;
      return left.id - right.id;
    });
}
