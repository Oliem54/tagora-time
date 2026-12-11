/**
 * In-memory disposable commissions and deliveries.
 * Active only for a named local persona. Never reads or writes Supabase.
 * Amounts come from the existing commission calculator. There is no template entity.
 */

import {
  calculateRuleCommission,
  computeProgressPercent,
  deriveObjectiveStatus,
  salesBasisForObjective,
} from "@/app/lib/commissions/calculate.server";
import {
  todayIsoLocal,
  type CommissionEntryRow,
  type CommissionRuleRow,
  type SalesObjectiveRow,
} from "@/app/lib/commissions/commissions.shared";
import { deliveryCompanyDenied } from "@/app/lib/livraisons/session-company-scope.shared";
import {
  LOCAL_E2E_CHAUFFEUR_ID,
  LOCAL_E2E_COMPANY_NORD,
  LOCAL_E2E_COMPANY_SUD,
  LOCAL_E2E_DAY,
  type LocalE2eIdentity,
} from "@/app/lib/auth/horora-local-e2e-persona.shared";

export const LOCAL_E2E_OTHER_CHAUFFEUR_ID = 910002;
export const LOCAL_E2E_ARCHIVE_ID = 9188;

const PERIOD_START = "2026-11-01";
const PERIOD_END = "2026-12-31";
const STAMP = "2026-11-29T12:00:00.000Z";

type ObjectiveSeed = {
  id: string;
  title: string;
  description: string;
  chauffeurId: number;
  company: string;
  targetType: SalesObjectiveRow["target_type"];
  targetAmount: number | null;
  targetSalesCount: number | null;
  achievedAmount: number;
  achievedSalesCount: number;
  rule: CommissionRuleRow;
  entryStatus: CommissionEntryRow["status"];
};

function rule(
  id: string,
  objectiveId: string,
  partial: Pick<
    CommissionRuleRow,
    "rule_name" | "rule_type" | "fixed_amount" | "percentage_rate" | "tier_config"
  >
): CommissionRuleRow {
  return {
    id,
    objective_id: objectiveId,
    achievement_bonus_amount: null,
    is_active: true,
    ...partial,
  };
}

const SEEDS: ObjectiveSeed[] = [
  {
    id: "e2e-obj-fixe",
    title: "Objectif montant fixe",
    description: "Commission fictive a montant fixe.",
    chauffeurId: LOCAL_E2E_CHAUFFEUR_ID,
    company: LOCAL_E2E_COMPANY_NORD,
    targetType: "amount",
    targetAmount: 500,
    targetSalesCount: null,
    achievedAmount: 500,
    achievedSalesCount: 0,
    entryStatus: "estimated",
    rule: rule("e2e-rule-fixe", "e2e-obj-fixe", {
      rule_name: "Montant fixe",
      rule_type: "fixed",
      fixed_amount: 150,
      percentage_rate: null,
      tier_config: [],
    }),
  },
  {
    id: "e2e-obj-pourcentage",
    title: "Objectif pourcentage",
    description: "Commission fictive en pourcentage du montant realise.",
    chauffeurId: LOCAL_E2E_CHAUFFEUR_ID,
    company: LOCAL_E2E_COMPANY_NORD,
    targetType: "amount",
    targetAmount: 2000,
    targetSalesCount: null,
    achievedAmount: 2000,
    achievedSalesCount: 0,
    entryStatus: "pending_validation",
    rule: rule("e2e-rule-pourcentage", "e2e-obj-pourcentage", {
      rule_name: "Pourcentage",
      rule_type: "percentage",
      fixed_amount: null,
      percentage_rate: 10,
      tier_config: [],
    }),
  },
  {
    id: "e2e-obj-unites",
    title: "Objectif unites et paliers",
    description: "Objectif fictif en unites, bonus par palier sur le montant realise.",
    chauffeurId: LOCAL_E2E_CHAUFFEUR_ID,
    company: LOCAL_E2E_COMPANY_NORD,
    targetType: "sales_count",
    targetAmount: null,
    targetSalesCount: 10,
    achievedAmount: 1000,
    achievedSalesCount: 4,
    entryStatus: "estimated",
    rule: rule("e2e-rule-paliers", "e2e-obj-unites", {
      rule_name: "Bonus par palier",
      rule_type: "tier_bonus",
      fixed_amount: null,
      percentage_rate: null,
      tier_config: [
        { threshold: 500, bonus_amount: 25 },
        { threshold: 1000, bonus_amount: 50 },
      ],
    }),
  },
  {
    id: "e2e-obj-sud",
    title: "Objectif autre entreprise",
    description: "Doit rester invisible pour Atelier Nord.",
    chauffeurId: LOCAL_E2E_OTHER_CHAUFFEUR_ID,
    company: LOCAL_E2E_COMPANY_SUD,
    targetType: "amount",
    targetAmount: 900,
    targetSalesCount: null,
    achievedAmount: 900,
    achievedSalesCount: 0,
    entryStatus: "estimated",
    rule: rule("e2e-rule-sud", "e2e-obj-sud", {
      rule_name: "Montant fixe autre entreprise",
      rule_type: "fixed",
      fixed_amount: 999,
      percentage_rate: null,
      tier_config: [],
    }),
  },
];

export type LocalE2eObjective = SalesObjectiveRow & {
  entries_count: number;
  entries_pending_validation: number;
  entries_paid: number;
  total_sales_basis_amount: number;
  total_calculated_amount: number;
};

export type LocalE2eCalculated = {
  objective: LocalE2eObjective;
  rule: CommissionRuleRow;
  entry: CommissionEntryRow;
};

function buildCalculated(seed: ObjectiveSeed, todayIso: string): LocalE2eCalculated {
  const objectiveBase: SalesObjectiveRow = {
    id: seed.id,
    title: seed.title,
    description: seed.description,
    chauffeur_id: seed.chauffeurId,
    team_name: null,
    period_start: PERIOD_START,
    period_end: PERIOD_END,
    target_type: seed.targetType,
    target_amount: seed.targetAmount,
    target_sales_count: seed.targetSalesCount,
    achieved_amount: seed.achievedAmount,
    achieved_sales_count: seed.achievedSalesCount,
    status: "active",
    company_context: seed.company,
    created_by_name: "Admin Fictif",
    updated_by_name: "Admin Fictif",
    created_at: STAMP,
    updated_at: STAMP,
    chauffeur_label:
      seed.chauffeurId === LOCAL_E2E_CHAUFFEUR_ID ? "Livreur Fictif" : "Chauffeur Sud Fictif",
  };
  const computed = deriveObjectiveStatus(objectiveBase, todayIso);
  const basis = salesBasisForObjective(objectiveBase);
  const calculated = calculateRuleCommission(seed.rule, basis, computed === "achieved");
  const objective: LocalE2eObjective = {
    ...objectiveBase,
    status: computed,
    computed_status: computed,
    progress_percent: computeProgressPercent(objectiveBase),
    entries_count: 1,
    entries_pending_validation: seed.entryStatus === "pending_validation" ? 1 : 0,
    entries_paid: 0,
    total_sales_basis_amount: basis,
    total_calculated_amount: calculated,
  };
  const entry: CommissionEntryRow = {
    id: `e2e-entry-${seed.id}`,
    objective_id: seed.id,
    rule_id: seed.rule.id,
    chauffeur_id: seed.chauffeurId,
    team_name: null,
    label: seed.rule.rule_name,
    period_start: PERIOD_START,
    period_end: PERIOD_END,
    sales_basis_amount: basis,
    calculated_amount: calculated,
    status: seed.entryStatus,
    validated_at: null,
    paid_at: null,
    notes: "Entree fictive calculee par le moteur existant.",
    created_at: STAMP,
    objective_title: seed.title,
    assignee_label: objective.chauffeur_label,
  };
  return { objective, rule: seed.rule, entry };
}

export function localE2eCalculations(todayIso = todayIsoLocal()) {
  return SEEDS.map((seed) => buildCalculated(seed, todayIso));
}

export function localE2eVisibleCalculations(
  companies: readonly string[],
  todayIso = todayIsoLocal()
) {
  return localE2eCalculations(todayIso).filter(
    (item) => !deliveryCompanyDenied(item.objective.company_context, companies)
  );
}

export type LocalE2eStop = {
  id: number;
  client: string;
  adresse: string;
  ville: string;
  date_livraison: string;
  heure_prevue: string;
  ordre_arret: number;
  latitude: number | null;
  longitude: number | null;
  statut: string;
  company_context: string;
  chauffeur_id: number;
  type_operation: string;
  contact_phone_primary: string;
  commentaire_operationnel: string;
};

export type LocalE2eProof = {
  id: string;
  module_source: string;
  source_id: string;
  type_preuve: string;
  categorie: string;
  nom: string;
  date_heure: string;
  cree_par: string;
  mime_type: string;
  taille: number;
  commentaire: string;
  statut: string;
  bytes: Uint8Array;
};

type Store = {
  stops: LocalE2eStop[];
  proofs: LocalE2eProof[];
};

function seedStops(): LocalE2eStop[] {
  return [
    {
      id: 9101,
      client: "Client Fictif Nord",
      adresse: "1 Rue Fictive",
      ville: "Montreal",
      date_livraison: LOCAL_E2E_DAY,
      heure_prevue: "08:00",
      ordre_arret: 1,
      latitude: 45.501,
      longitude: -73.567,
      statut: "planifiee",
      company_context: LOCAL_E2E_COMPANY_NORD,
      chauffeur_id: LOCAL_E2E_CHAUFFEUR_ID,
      type_operation: "livraison",
      contact_phone_primary: "5550100101",
      commentaire_operationnel: "Arret fictif 1.",
    },
    {
      id: 9102,
      client: "Client Sans Coordonnees",
      adresse: "9 Rue A Repositionner",
      ville: "Montreal",
      date_livraison: LOCAL_E2E_DAY,
      heure_prevue: "09:30",
      ordre_arret: 2,
      latitude: null,
      longitude: null,
      statut: "planifiee",
      company_context: LOCAL_E2E_COMPANY_NORD,
      chauffeur_id: LOCAL_E2E_CHAUFFEUR_ID,
      type_operation: "livraison",
      contact_phone_primary: "5550100102",
      commentaire_operationnel: "Adresse fictive a repositionner.",
    },
    {
      id: 9103,
      client: "Client Fictif Suite",
      adresse: "3 Rue Fictive",
      ville: "Montreal",
      date_livraison: LOCAL_E2E_DAY,
      heure_prevue: "11:00",
      ordre_arret: 3,
      latitude: 45.508,
      longitude: -73.554,
      statut: "planifiee",
      company_context: LOCAL_E2E_COMPANY_NORD,
      chauffeur_id: LOCAL_E2E_CHAUFFEUR_ID,
      type_operation: "livraison",
      contact_phone_primary: "5550100103",
      commentaire_operationnel: "Arret fictif 3.",
    },
    {
      id: 9199,
      client: "Client Autre Entreprise",
      adresse: "1 Rue Sud Fictive",
      ville: "Montreal",
      date_livraison: LOCAL_E2E_DAY,
      heure_prevue: "07:00",
      ordre_arret: 1,
      latitude: 45.49,
      longitude: -73.58,
      statut: "planifiee",
      company_context: LOCAL_E2E_COMPANY_SUD,
      chauffeur_id: LOCAL_E2E_OTHER_CHAUFFEUR_ID,
      type_operation: "livraison",
      contact_phone_primary: "5550100199",
      commentaire_operationnel: "Doit rester invisible pour Atelier Nord.",
    },
    {
      id: LOCAL_E2E_ARCHIVE_ID,
      client: "Client Archive Fictif",
      adresse: "4 Rue Archive",
      ville: "Montreal",
      date_livraison: "2026-11-28",
      heure_prevue: "15:00",
      ordre_arret: 1,
      latitude: 45.5,
      longitude: -73.56,
      statut: "livree",
      company_context: LOCAL_E2E_COMPANY_NORD,
      chauffeur_id: LOCAL_E2E_CHAUFFEUR_ID,
      type_operation: "livraison",
      contact_phone_primary: "5550100188",
      commentaire_operationnel: "Livraison fictive deja archivee.",
    },
  ];
}

const TINY_PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64"
  )
);

function seedProofs(): LocalE2eProof[] {
  return [
    {
      id: "e2e-proof-archive",
      module_source: "livraison",
      source_id: String(LOCAL_E2E_ARCHIVE_ID),
      type_preuve: "signature",
      categorie: "signature",
      nom: "signature-archive-fictive.png",
      date_heure: STAMP,
      cree_par: "Livreur Fictif",
      mime_type: "image/png",
      taille: TINY_PNG.byteLength,
      commentaire: "Signature jetable deja archivee.",
      statut: "actif",
      bytes: TINY_PNG,
    },
  ];
}

let store: Store = { stops: seedStops(), proofs: seedProofs() };

export function resetLocalE2eStore() {
  store = { stops: seedStops(), proofs: seedProofs() };
}

function visibleStops(companies: readonly string[]) {
  return store.stops.filter((stop) => !deliveryCompanyDenied(stop.company_context, companies));
}

export function localE2eDayRows(input: {
  date: string;
  mode: string;
  companies: readonly string[];
}) {
  return visibleStops(input.companies)
    .filter((stop) => stop.date_livraison === input.date)
    .filter((stop) =>
      input.mode === "ramassage"
        ? stop.type_operation === "ramassage_client"
        : stop.type_operation !== "ramassage_client"
    )
    .sort((left, right) => left.ordre_arret - right.ordre_arret || left.id - right.id);
}

export function localE2eFindStop(id: number, companies: readonly string[]) {
  const stop = store.stops.find((item) => item.id === id);
  if (!stop || deliveryCompanyDenied(stop.company_context, companies)) return null;
  return stop;
}

export function localE2ePatchStop(
  id: number,
  companies: readonly string[],
  patch: Record<string, unknown>
) {
  const stop = localE2eFindStop(id, companies);
  if (!stop) return null;
  for (const [key, value] of Object.entries(patch)) {
    if (key in stop) {
      (stop as Record<string, unknown>)[key] = value;
    }
  }
  return { ...stop };
}

export function localE2eMarkEnRoute(id: number, companies: readonly string[]) {
  const stop = localE2eFindStop(id, companies);
  if (!stop) return null;
  if (stop.statut === "livree" || stop.statut === "annulee") return { error: stop.statut };
  stop.statut = "en_cours";
  stop.commentaire_operationnel = "En route, sans notification reelle.";
  return { stop: { ...stop } };
}

export function localE2eProofsFor(sourceId: string, companies: readonly string[]) {
  const stop = localE2eFindStop(Number(sourceId), companies);
  if (!stop) return null;
  return store.proofs.filter((proof) => proof.source_id === sourceId);
}

export function localE2eAddProof(input: {
  sourceId: string;
  companies: readonly string[];
  typePreuve: string;
  categorie: string;
  nom: string;
  mimeType: string;
  commentaire: string;
  bytes: Uint8Array;
  createdBy: string;
}) {
  const stop = localE2eFindStop(Number(input.sourceId), input.companies);
  if (!stop) return null;
  const proof: LocalE2eProof = {
    id: `e2e-proof-${store.proofs.length + 1}`,
    module_source: "livraison",
    source_id: input.sourceId,
    type_preuve: input.typePreuve,
    categorie: input.categorie,
    nom: input.nom,
    date_heure: new Date().toISOString(),
    cree_par: input.createdBy,
    mime_type: input.mimeType,
    taille: input.bytes.byteLength,
    commentaire: input.commentaire,
    statut: "actif",
    bytes: input.bytes,
  };
  store.proofs.push(proof);
  return proof;
}

export function localE2eProofById(id: string, companies: readonly string[]) {
  const proof = store.proofs.find((item) => item.id === id);
  if (!proof) return null;
  if (!localE2eFindStop(Number(proof.source_id), companies)) return null;
  return proof;
}

export function localE2eArchiveItems(companies: readonly string[]) {
  return visibleStops(companies)
    .filter((stop) => stop.statut === "livree")
    .map((stop) => ({
      id: stop.id,
      type: "livraison",
      status: stop.statut,
      plannedDate: stop.date_livraison,
      client: stop.client,
      address: stop.adresse,
      commande: "",
      facture: "",
      phone: stop.contact_phone_primary,
      email: "",
      company: stop.company_context,
      chauffeurLabel: "Livreur Fictif",
      vehiculeLabel: "",
      remorqueLabel: "",
      proofCount: store.proofs.filter((proof) => proof.source_id === String(stop.id)).length,
    }));
}

export function localE2eChauffeurOptions(companies: readonly string[]) {
  const options = [
    { id: LOCAL_E2E_CHAUFFEUR_ID, label: "Livreur Fictif", company: LOCAL_E2E_COMPANY_NORD },
    {
      id: LOCAL_E2E_OTHER_CHAUFFEUR_ID,
      label: "Chauffeur Sud Fictif",
      company: LOCAL_E2E_COMPANY_SUD,
    },
  ];
  return options.filter((item) => !deliveryCompanyDenied(item.company, companies));
}

const CHAUFFEUR_COMPANY: Record<number, string> = {
  [LOCAL_E2E_CHAUFFEUR_ID]: LOCAL_E2E_COMPANY_NORD,
  [LOCAL_E2E_OTHER_CHAUFFEUR_ID]: LOCAL_E2E_COMPANY_SUD,
};

export function localE2eBookGrant(identity: LocalE2eIdentity, chauffeurId: number) {
  const company = CHAUFFEUR_COMPANY[chauffeurId];
  if (!company || !identity.companies.includes(company)) return false;
  if (identity.role === "admin") return true;
  if (identity.persona === "direction") return chauffeurId === LOCAL_E2E_CHAUFFEUR_ID;
  return false;
}

export function localE2eOperationalObjective(objective: LocalE2eObjective) {
  return {
    id: objective.id,
    title: objective.title,
    description: objective.description,
    chauffeur_id: objective.chauffeur_id,
    team_name: objective.team_name,
    period_start: objective.period_start,
    period_end: objective.period_end,
    target_type: objective.target_type,
    target_sales_count: objective.target_sales_count,
    achieved_sales_count: objective.achieved_sales_count,
    status: objective.status,
    entries_count: objective.entries_count,
    entries_pending_validation: objective.entries_pending_validation,
    entries_paid: objective.entries_paid,
    created_by_name: objective.created_by_name,
    created_at: objective.created_at,
    updated_at: objective.updated_at,
  };
}
