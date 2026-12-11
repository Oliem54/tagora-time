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

export type AuthorizedWriteCompany =
  | { ok: true; company: string }
  | { ok: false; status: 403 | 409; error: string };

/**
 * A write chooses one company the session already authorizes.
 * Zero companies refuse. One company is selected automatically.
 * Several companies require an explicit choice that is on the session list.
 */
export function resolveAuthorizedWriteCompany(
  companies: readonly string[] | null | undefined,
  requested: string | null | undefined
): AuthorizedWriteCompany {
  const allowed = recordedCompanyCodes(companies);
  const choice = (requested ?? "").trim();
  if (allowed.length === 0) {
    return { ok: false, status: 403, error: "Aucune entreprise autorisée." };
  }
  if (allowed.length === 1) {
    if (choice && choice !== allowed[0]) {
      return { ok: false, status: 403, error: "Entreprise non autorisée." };
    }
    return { ok: true, company: allowed[0] };
  }
  if (!choice) {
    return { ok: false, status: 409, error: "Choisissez l'entreprise autorisée." };
  }
  if (!allowed.includes(choice)) {
    return { ok: false, status: 403, error: "Entreprise non autorisée." };
  }
  return { ok: true, company: choice };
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
