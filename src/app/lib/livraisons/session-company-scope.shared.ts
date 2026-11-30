export function recordedCompanyCodes(companies: readonly string[] | null | undefined) {
  return Array.from(
    new Set(
      (companies ?? [])
        .map((company) => company.trim())
        .filter((company) => company.length > 0)
    )
  );
}

/**
 * A browser-supplied company never grants access.
 * When the session already carries companies, a row outside that list is hidden.
 * An empty session list does not invent a company and does not hide historical rows.
 */
export function deliveryCompanyDenied(
  company: string | null | undefined,
  companies: readonly string[]
) {
  if (companies.length === 0) return false;
  const value = (company ?? "").trim();
  return value.length === 0 || !companies.includes(value);
}

export function browserCompanyIsRejected(
  requestedCompany: string | null | undefined,
  companies: readonly string[]
) {
  const requested = (requestedCompany ?? "").trim();
  if (!requested) return false;
  if (companies.length === 0) return true;
  return !companies.includes(requested);
}
