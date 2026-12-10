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
