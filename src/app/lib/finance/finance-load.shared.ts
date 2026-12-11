/** Dates select employees; they do not recompute payroll_company_summary totals. */
export const PAYROLL_CUMULATIVE_NOTICE =
  "Les dates gardent les employés dont la première et la dernière date connues croisent l'intervalle. Les heures et les montants restent les cumuls enregistrés. Ils ne sont pas recalculés.";

export const PAYROLL_SESSION_UNREAD =
  "La session de lecture n'est pas attachée. Aucun total n'est affiché.";

export const PAYROLL_RANGE_EMPTY =
  "Aucun employé dont l'activité connue croise cet intervalle.";

export function financeDataUnavailable(raw: string): string {
  const text = raw.toLowerCase();
  const missingView =
    text.includes("schema cache") ||
    text.includes("could not find") ||
    text.includes("does not exist") ||
    text.includes("pgrst") ||
    text.includes("42p01");
  if (missingView) {
    return "Cette vue de paie n'est pas disponible. Aucun montant n'est affiché, et un zéro ne remplace pas les données manquantes.";
  }
  const technical =
    text.includes("jwt") ||
    text.includes("stack") ||
    text.includes("syntax") ||
    raw.length > 180;
  if (technical) {
    return "Le chargement de la paie a échoué. Aucun montant n'est affiché.";
  }
  return raw;
}
