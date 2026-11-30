/**
 * Named local identities for disposable HORORA exercises.
 * Ignored unless the local Nexus fixture gate is already open.
 * Does not grant a real account and does not write Nexus.
 */

import type { AppPermission } from "@/app/lib/auth/permissions";
import type { AppRole } from "@/app/lib/auth/roles";
import { isProcessLocalNexusFixtureEnabled } from "@/app/lib/auth/horora-local-nexus-fixture";

export const HORORA_LOCAL_E2E_PERSONA_COOKIE = "horora_local_e2e_persona" as const;

export const LOCAL_E2E_COMPANY_NORD = "atelier_nord" as const;
export const LOCAL_E2E_COMPANY_SUD = "atelier_sud" as const;
export const LOCAL_E2E_CHAUFFEUR_ID = 910001 as const;
export const LOCAL_E2E_LIVREUR_USER_ID = "00000000-0000-4000-8000-0000000000b3" as const;
export const LOCAL_E2E_DAY = "2026-11-29" as const;

export const LOCAL_E2E_PERSONAS = [
  "admin",
  "admin_limite",
  "direction",
  "livreur",
  "sans_livraison",
] as const;

export type LocalE2ePersona = (typeof LOCAL_E2E_PERSONAS)[number];

export type LocalE2eIdentity = {
  persona: LocalE2ePersona;
  userId: string;
  role: AppRole;
  email: string;
  displayName: string;
  permissions: readonly AppPermission[];
  companies: readonly string[];
  company: string;
  chauffeurId: number | null;
};

const IDENTITIES: Record<LocalE2ePersona, LocalE2eIdentity> = {
  admin: {
    persona: "admin",
    userId: "00000000-0000-4000-8000-0000000000b1",
    role: "admin",
    email: "admin.fictif@horora.invalid",
    displayName: "Admin Fictif",
    permissions: ["terrain", "livraisons", "commissions"],
    companies: [LOCAL_E2E_COMPANY_NORD, LOCAL_E2E_COMPANY_SUD],
    company: LOCAL_E2E_COMPANY_NORD,
    chauffeurId: null,
  },
  admin_limite: {
    persona: "admin_limite",
    userId: "00000000-0000-4000-8000-0000000000b5",
    role: "admin",
    email: "admin.limite@horora.invalid",
    displayName: "Admin Limite Fictif",
    permissions: ["terrain", "livraisons", "commissions"],
    companies: [LOCAL_E2E_COMPANY_NORD],
    company: LOCAL_E2E_COMPANY_NORD,
    chauffeurId: null,
  },
  direction: {
    persona: "direction",
    userId: "00000000-0000-4000-8000-0000000000b2",
    role: "direction",
    email: "direction.fictive@horora.invalid",
    displayName: "Direction Fictive",
    permissions: ["terrain", "livraisons", "commissions"],
    companies: [LOCAL_E2E_COMPANY_NORD],
    company: LOCAL_E2E_COMPANY_NORD,
    chauffeurId: null,
  },
  livreur: {
    persona: "livreur",
    userId: LOCAL_E2E_LIVREUR_USER_ID,
    role: "employe",
    email: "livreur.fictif@horora.invalid",
    displayName: "Livreur Fictif",
    permissions: ["terrain", "livraisons"],
    companies: [LOCAL_E2E_COMPANY_NORD],
    company: LOCAL_E2E_COMPANY_NORD,
    chauffeurId: LOCAL_E2E_CHAUFFEUR_ID,
  },
  sans_livraison: {
    persona: "sans_livraison",
    userId: "00000000-0000-4000-8000-0000000000b4",
    role: "employe",
    email: "sans.livraison@horora.invalid",
    displayName: "Employe Sans Livraison",
    permissions: ["terrain"],
    companies: [LOCAL_E2E_COMPANY_NORD],
    company: LOCAL_E2E_COMPANY_NORD,
    chauffeurId: null,
  },
};

export function parseLocalE2ePersona(raw: string | null | undefined): LocalE2ePersona | null {
  const value = raw?.trim();
  if (!value) return null;
  return LOCAL_E2E_PERSONAS.includes(value as LocalE2ePersona)
    ? (value as LocalE2ePersona)
    : null;
}

export function resolveLocalE2eIdentity(input: {
  fixtureEnabled: boolean;
  cookie: string | null | undefined;
}): LocalE2eIdentity | null {
  if (!input.fixtureEnabled) return null;
  const persona = parseLocalE2ePersona(input.cookie);
  return persona ? IDENTITIES[persona] : null;
}

export function localE2eIdentityFromRequest(input: {
  hostname: string | null | undefined;
  cookie: string | null | undefined;
}): LocalE2eIdentity | null {
  return resolveLocalE2eIdentity({
    fixtureEnabled: isProcessLocalNexusFixtureEnabled(input.hostname),
    cookie: input.cookie,
  });
}
