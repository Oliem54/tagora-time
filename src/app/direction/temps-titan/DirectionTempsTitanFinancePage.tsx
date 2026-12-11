"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import DirectionFinancePhase2Notice from "@/app/components/admin/DirectionFinancePhase2Notice";
import { hasFinanceModuleAccess } from "@/app/lib/auth/admin-finance";
import HeaderTagora from "@/app/components/HeaderTagora";
import AccessNotice from "@/app/components/AccessNotice";
import { supabase } from "@/app/lib/supabase/client";
import { useCurrentAccess } from "@/app/hooks/useCurrentAccess";
import {
  financeDataUnavailable,
  PAYROLL_SESSION_UNREAD,
} from "@/app/lib/finance/finance-load.shared";
import { civilDateIso, firstCivilDayOfMonthIso } from "@/app/lib/datetime/civil-date.shared";
import {
  ACCOUNT_REQUEST_COMPANIES,
  getCompanyLabel,
  type AccountRequestCompany,
} from "@/app/lib/account-requests.shared";
import {
  buildBreakEntries,
  computeWorkTimeSummary,
} from "@/app/lib/work-time";

type PaymentStatus = "paye" | "non_paye" | "";

type Employe = {
  id: string | number;
  nom: string;
  taux_base_titan: number | null;
  social_benefits_percent: number | null;
  primary_company?: AccountRequestCompany | null;
};

type TempsTitanDbRow = {
  id: string | number;
  employe_id: string | number | null;
  employe_nom: string | null;
  date_travail: string | null;
  heure_debut: string | null;
  heure_fin: string | null;
  duree_totale: string | number | null;
  duree_heures: number | null;
  presence_minutes: number | null;
  paid_break_minutes: number | null;
  unpaid_break_minutes: number | null;
  payable_minutes: number | null;
  facturable_minutes: number | null;
  temps_presence: string | null;
  temps_payable: string | null;
  temps_non_payable: string | null;
  temps_facturable: string | null;
  type_travail: string | null;
  livraison: string | null;
  notes: string | null;
  refacturee_a_titan: boolean | null;
  statut_paiement_titan: string | null;
  taux_salaire_h: number | null;
  marge_h: number | null;
  taux_total_h: number | null;
  total_salaire: number | null;
  total_benefice: number | null;
  total_titan: number | null;
  company_context: AccountRequestCompany | null;
};

type SortieTitanRow = {
  id: string | number;
  chauffeur_id: string | number | null;
  livraison_id: string | number | null;
  date_sortie: string | null;
  temps_total: string | null;
  payable_minutes: number | null;
  temps_payable: string | null;
  temps_non_payable: string | null;
  facturable_minutes: number | null;
  refacturer_a_titan: boolean | null;
  company_context: AccountRequestCompany | null;
};

type UnifiedRow = {
  source: "manuel" | "sortie";
  sourceId: string;
  id: string | number;
  employe_nom: string;
  date_travail: string;
  duree_totale: string;
  duree_heures: number;
  presence_text: string;
  payable_text: string;
  non_payable_text: string;
  type_travail: string;
  livraison: string;
  refacturee_a_titan: boolean;
  statut_paiement_titan: PaymentStatus;
  total_titan: number;
  total_salaire: number;
  total_benefice: number;
  company_context: AccountRequestCompany | null;
};

type FormState = {
  employe_id: string;
  date_travail: string;
  heure_debut: string;
  heure_fin: string;
  morning_break_minutes: string;
  morning_break_paid: "paid" | "unpaid";
  lunch_minutes: string;
  lunch_paid: "paid" | "unpaid";
  afternoon_break_minutes: string;
  afternoon_break_paid: "paid" | "unpaid";
  type_travail: string;
  notes: string;
  company_context: AccountRequestCompany | "";
};

function todayIso() {
  return civilDateIso(new Date());
}

function firstDayOfMonthIso() {
  return firstCivilDayOfMonthIso(new Date());
}

function initialForm(): FormState {
  return {
    employe_id: "",
    date_travail: todayIso(),
    heure_debut: "",
    heure_fin: "",
    morning_break_minutes: "0",
    morning_break_paid: "paid",
    lunch_minutes: "0",
    lunch_paid: "unpaid",
    afternoon_break_minutes: "0",
    afternoon_break_paid: "paid",
    type_travail: "entrepot",
    notes: "",
    company_context: "",
  };
}

function toNumber(value: unknown) {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" }).format(value);
}

function formatHours(value: number) {
  return `${value.toFixed(2)} h`;
}

function diffHours(start: string, end: string) {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  const diff = eh * 60 + em - (sh * 60 + sm);
  return diff > 0 ? diff / 60 : 0;
}

function hoursToText(hours: number) {
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

function parseHoursFromText(value: string | null | undefined) {
  if (!value) return 0;
  const hourMinuteMatch = value.match(/(\d+)\s*h\s*(\d+)\s*m/i);
  if (hourMinuteMatch) {
    return Number(hourMinuteMatch[1]) + Number(hourMinuteMatch[2]) / 60;
  }
  const numeric = Number(String(value).replace(",", "."));
  return Number.isFinite(numeric) ? numeric : 0;
}

function normalizePaymentStatus(value: unknown): PaymentStatus {
  if (value === "paye") return "paye";
  if (value === "non_paye") return "non_paye";
  return "";
}

export default function TempsTitanPage() {
  const { user, loading: accessLoading, hasPermission } = useCurrentAccess();

  const [employes, setEmployes] = useState<Employe[]>([]);
  const [tempsTitan, setTempsTitan] = useState<TempsTitanDbRow[]>([]);
  const [sortiesTitan, setSortiesTitan] = useState<SortieTitanRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [linkedDataNotice, setLinkedDataNotice] = useState("");
  const [form, setForm] = useState<FormState>(initialForm());
  const [dateDebut, setDateDebut] = useState(firstDayOfMonthIso());
  const [dateFin, setDateFin] = useState(todayIso());
  const [companyFilter, setCompanyFilter] = useState<AccountRequestCompany | "">("");
  const employeSelection = useMemo(() => employes.find((item) => String(item.id) === form.employe_id), [employes, form.employe_id]);
  const resolvedCompanyContext =
    form.company_context || employeSelection?.primary_company || "";
  const titanBreaks = useMemo(
    () =>
      buildBreakEntries({
        morningMinutes: form.morning_break_minutes,
        morningPaid: form.morning_break_paid === "paid",
        lunchMinutes: form.lunch_minutes,
        lunchPaid: form.lunch_paid === "paid",
        afternoonMinutes: form.afternoon_break_minutes,
        afternoonPaid: form.afternoon_break_paid === "paid",
      }),
    [
      form.afternoon_break_minutes,
      form.afternoon_break_paid,
      form.lunch_minutes,
      form.lunch_paid,
      form.morning_break_minutes,
      form.morning_break_paid,
    ]
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    setSuccessMessage("");

    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) {
      setErrorMessage(PAYROLL_SESSION_UNREAD);
      setLoading(false);
      return;
    }

    const results = await Promise.allSettled([
      supabase.from("chauffeurs").select("id, nom, taux_base_titan, social_benefits_percent, primary_company").order("id", { ascending: true }),
      supabase.from("temps_titan").select("*").order("date_travail", { ascending: false }).order("id", { ascending: false }),
      supabase.from("sorties_terrain").select("id, chauffeur_id, livraison_id, date_sortie, temps_total, payable_minutes, temps_payable, temps_non_payable, facturable_minutes, refacturer_a_titan, company_context").eq("refacturer_a_titan", true).order("date_sortie", { ascending: false }),
    ]);

    const notices: string[] = [];
    const employesRes = results[0].status === "fulfilled" ? results[0].value : null;
    const tempsRes = results[1].status === "fulfilled" ? results[1].value : null;
    const sortiesRes = results[2].status === "fulfilled" ? results[2].value : null;

    if (!employesRes || employesRes.error) {
      notices.push("chauffeurs");
      setEmployes([]);
    } else {
      setEmployes((employesRes.data ?? []).map((row) => ({
        id: row.id,
        nom: row.nom ?? "",
        taux_base_titan: row.taux_base_titan != null ? Number(row.taux_base_titan) : null,
        social_benefits_percent:
          (row as Record<string, unknown>).social_benefits_percent != null
            ? Number((row as Record<string, unknown>).social_benefits_percent)
            : 15,
        primary_company: (row as Record<string, unknown>).primary_company as AccountRequestCompany | null,
      })));
    }

    if (!tempsRes || tempsRes.error) {
      setErrorMessage("Les entrees temps_titan ne sont pas accessibles pour le moment.");
      setTempsTitan([]);
    } else {
      setTempsTitan((tempsRes.data ?? []).map((row: Record<string, unknown>) => ({
        id: typeof row.id === "number" || typeof row.id === "string" ? row.id : 0,
        employe_id: typeof row.employe_id === "number" || typeof row.employe_id === "string" ? row.employe_id : null,
        employe_nom: typeof row.employe_nom === "string" ? row.employe_nom : null,
        date_travail: typeof row.date_travail === "string" ? row.date_travail : null,
        heure_debut: typeof row.heure_debut === "string" ? row.heure_debut : null,
        heure_fin: typeof row.heure_fin === "string" ? row.heure_fin : null,
        duree_totale: typeof row.duree_totale === "string" || typeof row.duree_totale === "number" ? row.duree_totale : null,
        duree_heures: toNumber(row.duree_heures),
        presence_minutes: toNumber(row.presence_minutes),
        paid_break_minutes: toNumber(row.paid_break_minutes),
        unpaid_break_minutes: toNumber(row.unpaid_break_minutes),
        payable_minutes: toNumber(row.payable_minutes),
        facturable_minutes: toNumber(row.facturable_minutes),
        temps_presence: typeof row.temps_presence === "string" ? row.temps_presence : null,
        temps_payable: typeof row.temps_payable === "string" ? row.temps_payable : null,
        temps_non_payable:
          typeof row.temps_non_payable === "string" ? row.temps_non_payable : null,
        temps_facturable:
          typeof row.temps_facturable === "string" ? row.temps_facturable : null,
        type_travail: typeof row.type_travail === "string" ? row.type_travail : null,
        livraison: typeof row.livraison === "string" ? row.livraison : null,
        notes: typeof row.notes === "string" ? row.notes : null,
        refacturee_a_titan: !!row.refacturee_a_titan,
        statut_paiement_titan: normalizePaymentStatus(row.statut_paiement_titan),
        taux_salaire_h: toNumber(row.taux_salaire_h),
        marge_h: toNumber(row.marge_h),
        taux_total_h: toNumber(row.taux_total_h),
        total_salaire: toNumber(row.total_salaire),
        total_benefice: toNumber(row.total_benefice),
        total_titan: toNumber(row.total_titan),
        company_context: typeof row.company_context === "string" ? (row.company_context as AccountRequestCompany) : null,
      })));
    }

    if (!sortiesRes || sortiesRes.error) {
      notices.push("sorties terrain intercompagnies");
      setSortiesTitan([]);
    } else {
      setSortiesTitan((sortiesRes.data ?? []) as SortieTitanRow[]);
    }

    setLinkedDataNotice(notices.length > 0 ? `Certaines donnees complementaires sont limitees sur ce compte : ${notices.join(", ")}.` : "");
    setLoading(false);
  }, []);

  const blocked =
    !accessLoading && !!user && !hasFinanceModuleAccess(user, hasPermission);
  const userId = user?.id ?? null;

  useEffect(() => {
    if (accessLoading || !userId || blocked) return;
    const timeout = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(timeout);
  }, [accessLoading, blocked, loadAll, userId]);

  const dureeCalculee = useMemo(() => diffHours(form.heure_debut, form.heure_fin), [form.heure_debut, form.heure_fin]);
  const titanSummary = useMemo(
    () =>
      computeWorkTimeSummary({
        start: form.heure_debut,
        end: form.heure_fin,
        breaks: titanBreaks,
      }),
    [form.heure_debut, form.heure_fin, titanBreaks]
  );
  const tauxBaseTitan = employeSelection?.taux_base_titan ?? 0;
  const socialBenefitsPercent = employeSelection?.social_benefits_percent ?? 15;
  const margeTitan = tauxBaseTitan * (socialBenefitsPercent / 100);
  const tauxTotalTitan = tauxBaseTitan + margeTitan;
  const totalSalaireCalcule = titanSummary.payableHours * tauxBaseTitan;
  const totalBeneficeCalcule = titanSummary.facturableHours * margeTitan;
  const totalTitanCalcule = titanSummary.facturableHours * tauxTotalTitan;

  const unifiedRows = useMemo<UnifiedRow[]>(() => {
    const employeMap = new Map(employes.map((item) => [String(item.id), item]));

    const manualRows = tempsTitan.map((row) => ({
      source: "manuel" as const,
      sourceId: `manuel-${row.id}`,
      id: row.id,
      employe_nom: row.employe_nom ?? "-",
      date_travail: row.date_travail ?? "",
      duree_totale:
        row.temps_payable ??
        (typeof row.duree_totale === "string"
          ? row.duree_totale
          : hoursToText(toNumber(row.duree_heures))),
      duree_heures:
        row.payable_minutes != null && row.payable_minutes > 0
          ? row.payable_minutes / 60
          : toNumber(row.duree_heures),
      presence_text:
        row.temps_presence ??
        (row.presence_minutes != null && row.presence_minutes > 0
          ? hoursToText(row.presence_minutes / 60)
          : row.temps_payable ??
            (typeof row.duree_totale === "string"
              ? row.duree_totale
              : hoursToText(toNumber(row.duree_heures)))),
      payable_text:
        row.temps_payable ??
        (row.payable_minutes != null && row.payable_minutes > 0
          ? hoursToText(row.payable_minutes / 60)
          : typeof row.duree_totale === "string"
            ? row.duree_totale
            : hoursToText(toNumber(row.duree_heures))),
      non_payable_text:
        row.temps_non_payable ??
        (row.unpaid_break_minutes != null && row.unpaid_break_minutes > 0
          ? hoursToText(row.unpaid_break_minutes / 60)
          : "0 min"),
      type_travail: row.type_travail ?? "",
      livraison: row.livraison ?? "-",
      refacturee_a_titan: !!row.refacturee_a_titan,
      statut_paiement_titan: normalizePaymentStatus(row.statut_paiement_titan),
      total_titan: toNumber(row.total_titan),
      total_salaire: toNumber(row.total_salaire),
      total_benefice: toNumber(row.total_benefice),
      company_context: row.company_context ?? null,
    }));

    const sortieRows = sortiesTitan.map((row) => {
      const employe = row.chauffeur_id ? employeMap.get(String(row.chauffeur_id)) : undefined;
      const base = toNumber(employe?.taux_base_titan);
      const benefitsPercent = employe?.social_benefits_percent ?? 15;
      const marge = base * (benefitsPercent / 100);
      const dureeHeures =
        row.payable_minutes != null && row.payable_minutes > 0
          ? row.payable_minutes / 60
          : parseHoursFromText(row.temps_total);
      return {
        source: "sortie" as const,
        sourceId: `sortie-${row.id}`,
        id: typeof row.id === "number" || typeof row.id === "string" ? row.id : 0,
        employe_nom: employe?.nom ?? "-",
        date_travail: row.date_sortie ?? "",
        duree_totale: row.temps_payable ?? row.temps_total ?? hoursToText(dureeHeures),
        duree_heures: dureeHeures,
        presence_text: row.temps_total ?? row.temps_payable ?? hoursToText(dureeHeures),
        payable_text: row.temps_payable ?? row.temps_total ?? hoursToText(dureeHeures),
        non_payable_text:
          row.temps_non_payable ??
          (row.payable_minutes != null && parseHoursFromText(row.temps_total) > dureeHeures
            ? hoursToText(parseHoursFromText(row.temps_total) - dureeHeures)
            : "0 min"),
        type_travail: "livraison",
        livraison: row.livraison_id ? `Livraison #${row.livraison_id}` : "-",
        refacturee_a_titan: true,
        statut_paiement_titan: "" as PaymentStatus,
        total_titan: dureeHeures * (base + marge),
        total_salaire: dureeHeures * base,
        total_benefice: dureeHeures * marge,
        company_context: row.company_context ?? employe?.primary_company ?? null,
      };
    });

    return [...manualRows, ...sortieRows].sort((a, b) => b.date_travail.localeCompare(a.date_travail));
  }, [employes, sortiesTitan, tempsTitan]);

  const filteredRows = useMemo(() => {
    return unifiedRows.filter(
      (row) =>
        (!dateDebut || row.date_travail >= dateDebut) &&
        (!dateFin || row.date_travail <= dateFin) &&
        (!companyFilter || row.company_context === companyFilter)
    );
  }, [companyFilter, dateDebut, dateFin, unifiedRows]);

  const totals = useMemo(() => {
    return {
      totalHeuresTitan: filteredRows.reduce((sum, row) => sum + row.duree_heures, 0),
      totalSalaire: filteredRows.reduce((sum, row) => sum + row.total_salaire, 0),
      totalBenefice: filteredRows.reduce((sum, row) => sum + row.total_benefice, 0),
      totalTitan: filteredRows.reduce((sum, row) => sum + row.total_titan, 0),
    };
  }, [filteredRows]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");

    if (!form.employe_id || !form.date_travail || !form.heure_debut || !form.heure_fin) {
      setErrorMessage("Completer employe, date, heure debut et heure fin avant d ajouter l entree de temps.");
      return;
    }

    if (!employeSelection || employeSelection.taux_base_titan == null) {
      setErrorMessage("Le taux horaire de base manque sur la fiche chauffeur selectionnee.");
      return;
    }

    if (dureeCalculee <= 0) {
      setErrorMessage("La duree calculee doit etre superieure a zero.");
      return;
    }

    if (titanSummary.payableMinutes <= 0) {
      setErrorMessage("Le temps payable doit etre superieur a zero.");
      return;
    }

    if (!resolvedCompanyContext) {
      setErrorMessage("Choisir une compagnie du travail avant d ajouter l entree de temps.");
      return;
    }

    setSaving(true);
    const { error } = await supabase.from("temps_titan").insert({
      employe_id: form.employe_id,
      employe_nom: employeSelection.nom,
      date_travail: form.date_travail,
      heure_debut: form.heure_debut,
      heure_fin: form.heure_fin,
      duree_totale: titanSummary.payableText,
      duree_heures: titanSummary.payableHours,
      morning_break_minutes: Number(form.morning_break_minutes || 0),
      morning_break_paid: form.morning_break_paid === "paid",
      lunch_minutes: Number(form.lunch_minutes || 0),
      lunch_paid: form.lunch_paid === "paid",
      afternoon_break_minutes: Number(form.afternoon_break_minutes || 0),
      afternoon_break_paid: form.afternoon_break_paid === "paid",
      presence_minutes: titanSummary.presenceMinutes,
      paid_break_minutes: titanSummary.paidBreakMinutes,
      unpaid_break_minutes: titanSummary.unpaidBreakMinutes,
      payable_minutes: titanSummary.payableMinutes,
      facturable_minutes: titanSummary.facturableMinutes,
      temps_presence: titanSummary.presenceText,
      temps_payable: titanSummary.payableText,
      temps_non_payable: titanSummary.nonPayableText,
      temps_facturable: titanSummary.facturableText,
      company_context: resolvedCompanyContext || null,
      type_travail: form.type_travail,
      notes: form.notes || null,
      ajoute_manuellement: true,
      cree_par_direction: true,
      refacturee_a_titan: false,
      taux_salaire_h: tauxBaseTitan,
      marge_h: margeTitan,
      taux_total_h: tauxTotalTitan,
      total_salaire: totalSalaireCalcule,
      total_benefice: totalBeneficeCalcule,
      total_titan: totalTitanCalcule,
    });

    setSaving(false);

    if (error) {
      setErrorMessage(error.message);
      return;
    }

    setSuccessMessage("Entree de temps ajoutee.");
    setForm(initialForm());
    await loadAll();
  }

  if (accessLoading || (!blocked && loading)) {
    return (
      <div className="page-container">
        <HeaderTagora title="Journal des heures et couts" subtitle="Suivi des heures, couts et refacturation intercompagnies Oliem / Titan" />
        <AccessNotice description="Verification des acces terrain et chargement des heures en cours." />
      </div>
    );
  }

  if (!user) {
    return null;
  }

  if (blocked) {
    return (
      <div className="page-container">
        <HeaderTagora title="Journal des heures et couts" subtitle="Suivi des heures, couts et refacturation intercompagnies Oliem / Titan" />
        <AccessNotice description="La permission terrain n est pas active sur ce compte. Le module Suivi des heures reste masque." />
      </div>
    );
  }

  return (
    <div className="page-container">
      <DirectionFinancePhase2Notice
        moduleName="Journal des heures et couts"
        adminHref="/admin/temps-titan-finance"
      />
      <HeaderTagora title="Journal des heures et couts" subtitle="Suivi des heures, couts et refacturation intercompagnies Oliem / Titan" />

      {errorMessage ? <AccessNotice title="Données indisponibles" description={financeDataUnavailable(errorMessage)} /> : null}
      {successMessage ? <div style={{ marginTop: errorMessage ? 18 : 0 }}><AccessNotice title="Operation validee" description={successMessage} /></div> : null}
      {linkedDataNotice ? <div style={{ marginTop: errorMessage || successMessage ? 18 : 0 }}><AccessNotice title="Acces partiel" description={linkedDataNotice} /></div> : null}

      <div className="tagora-panel" style={{ marginTop: 24 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16 }}>
          <StatCard label="Total heures periode" value={errorMessage ? "—" : formatHours(totals.totalHeuresTitan)} />
          <StatCard label="Total salaire" value={errorMessage ? "—" : formatMoney(totals.totalSalaire)} />
          <StatCard label="Total benefice" value={errorMessage ? "—" : formatMoney(totals.totalBenefice)} />
          <StatCard label="Total a refacturer" value={errorMessage ? "—" : formatMoney(totals.totalTitan)} />
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(340px, 1fr) minmax(0, 1.7fr)", gap: 24, alignItems: "start", marginTop: 24 }}>
        <section className="tagora-panel">
          <h2 className="section-title" style={{ marginBottom: 18 }}>Ajouter une entree de temps</h2>
          <form onSubmit={handleSubmit} className="tagora-form-grid">
            <label className="tagora-field"><span className="tagora-label">Employe</span><select value={form.employe_id} onChange={(e) => setForm((prev) => ({ ...prev, employe_id: e.target.value }))} className="tagora-input"><option value="">Choisir un employe</option>{employes.map((item) => <option key={String(item.id)} value={String(item.id)}>{item.nom}</option>)}</select></label>
            <label className="tagora-field"><span className="tagora-label">Date</span><input type="date" value={form.date_travail} onChange={(e) => setForm((prev) => ({ ...prev, date_travail: e.target.value }))} className="tagora-input" /></label>
            <label className="tagora-field"><span className="tagora-label">Heure debut</span><input type="time" value={form.heure_debut} onChange={(e) => setForm((prev) => ({ ...prev, heure_debut: e.target.value }))} className="tagora-input" /></label>
            <label className="tagora-field"><span className="tagora-label">Heure fin</span><input type="time" value={form.heure_fin} onChange={(e) => setForm((prev) => ({ ...prev, heure_fin: e.target.value }))} className="tagora-input" /></label>
            <label className="tagora-field"><span className="tagora-label">Type de travail</span><select value={form.type_travail} onChange={(e) => setForm((prev) => ({ ...prev, type_travail: e.target.value }))} className="tagora-input"><option value="entrepot">Entrepot</option><option value="manutention">Manutention</option><option value="chargement">Chargement</option><option value="dechargement">Dechargement</option><option value="assemblage">Assemblage</option><option value="autre">Autre</option></select></label>
            <label className="tagora-field"><span className="tagora-label">Compagnie</span><select value={resolvedCompanyContext} onChange={(e) => setForm((prev) => ({ ...prev, company_context: e.target.value as AccountRequestCompany | "" }))} className="tagora-input"><option value="">Choisir la compagnie</option>{ACCOUNT_REQUEST_COMPANIES.map((company) => <option key={company.value} value={company.value}>{company.label}</option>)}</select></label>
            <div className="tagora-panel-muted" style={{ gridColumn: "1 / -1" }}>
              <div className="tagora-label" style={{ marginBottom: 12 }}>Pauses et diner</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
                <label className="tagora-field"><span className="tagora-label">Pause matin</span><input type="number" min="0" value={form.morning_break_minutes} onChange={(e) => setForm((prev) => ({ ...prev, morning_break_minutes: e.target.value }))} className="tagora-input" /></label>
                <label className="tagora-field"><span className="tagora-label">Pause matin</span><select value={form.morning_break_paid} onChange={(e) => setForm((prev) => ({ ...prev, morning_break_paid: e.target.value as "paid" | "unpaid" }))} className="tagora-input"><option value="paid">Payee</option><option value="unpaid">Non payee</option></select></label>
                <label className="tagora-field"><span className="tagora-label">Diner</span><input type="number" min="0" value={form.lunch_minutes} onChange={(e) => setForm((prev) => ({ ...prev, lunch_minutes: e.target.value }))} className="tagora-input" /></label>
                <label className="tagora-field"><span className="tagora-label">Diner</span><select value={form.lunch_paid} onChange={(e) => setForm((prev) => ({ ...prev, lunch_paid: e.target.value as "paid" | "unpaid" }))} className="tagora-input"><option value="paid">Paye</option><option value="unpaid">Non paye</option></select></label>
                <label className="tagora-field"><span className="tagora-label">Pause apres-midi</span><input type="number" min="0" value={form.afternoon_break_minutes} onChange={(e) => setForm((prev) => ({ ...prev, afternoon_break_minutes: e.target.value }))} className="tagora-input" /></label>
                <label className="tagora-field"><span className="tagora-label">Pause apres-midi</span><select value={form.afternoon_break_paid} onChange={(e) => setForm((prev) => ({ ...prev, afternoon_break_paid: e.target.value as "paid" | "unpaid" }))} className="tagora-input"><option value="paid">Payee</option><option value="unpaid">Non payee</option></select></label>
              </div>
            </div>
            <div className="tagora-panel" style={{ margin: 0 }}><div className="tagora-label">Presence</div><div style={{ marginTop: 8, fontWeight: 700 }}>{titanSummary.presenceText}</div></div>
            <div className="tagora-panel" style={{ margin: 0 }}><div className="tagora-label">Pauses payees</div><div style={{ marginTop: 8, fontWeight: 700 }}>{titanSummary.paidBreakText}</div></div>
            <div className="tagora-panel" style={{ margin: 0 }}><div className="tagora-label">Pauses non payees</div><div style={{ marginTop: 8, fontWeight: 700 }}>{titanSummary.unpaidBreakText}</div></div>
            <div className="tagora-panel" style={{ margin: 0 }}><div className="tagora-label">Temps payable</div><div style={{ marginTop: 8, fontWeight: 700 }}>{titanSummary.payableText}</div></div>
            <div className="tagora-panel" style={{ margin: 0 }}><div className="tagora-label">Total a refacturer calcule</div><div style={{ marginTop: 8, fontWeight: 700 }}>{formatMoney(totalTitanCalcule)}</div></div>
            <label className="tagora-field" style={{ gridColumn: "1 / -1" }}><span className="tagora-label">Notes</span><textarea value={form.notes} onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))} className="tagora-textarea" /></label>
            <div className="actions-row" style={{ gridColumn: "1 / -1" }}>
              <button type="submit" disabled={saving} className="tagora-dark-action">{saving ? "Creation..." : "Creer"}</button>
              <button type="button" className="tagora-dark-outline-action" onClick={() => void loadAll()}>Actualiser</button>
            </div>
          </form>
        </section>

        <section className="tagora-panel">
          <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap", alignItems: "center", marginBottom: 18 }}>
            <div>
              <h2 className="section-title" style={{ marginBottom: 8 }}>Journal des heures</h2>
              <p className="tagora-note">Entrees manuelles et lignes issues des sorties terrain refacturables intercompagnies.</p>
            </div>
            <div className="actions-row">
              <select value={companyFilter} onChange={(e) => setCompanyFilter(e.target.value as AccountRequestCompany | "")} className="tagora-input">
                <option value="">Toutes les compagnies</option>
                {ACCOUNT_REQUEST_COMPANIES.map((company) => <option key={company.value} value={company.value}>{company.label}</option>)}
              </select>
              <input type="date" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} className="tagora-input" />
              <input type="date" value={dateFin} onChange={(e) => setDateFin(e.target.value)} className="tagora-input" />
            </div>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>Source</th>
                  <th style={thStyle}>ID</th>
                  <th style={thStyle}>Date</th>
                  <th style={thStyle}>Compagnie</th>
                  <th style={thStyle}>Employe</th>
                  <th style={thStyle}>Type</th>
                  <th style={thStyle}>Presence</th>
                  <th style={thStyle}>Non paye</th>
                  <th style={thStyle}>Payable</th>
                  <th style={thStyle}>Livraison</th>
                  <th style={thStyle}>Salaire</th>
                  <th style={thStyle}>Benefice</th>
                  <th style={thStyle}>Total a refacturer</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 ? (
                  <tr><td style={tdStyle} colSpan={13}>{errorMessage ? financeDataUnavailable(errorMessage) : "Aucune donnée sur la période."}</td></tr>
                ) : (
                  filteredRows.map((row) => (
                    <tr key={row.sourceId}>
                      <td style={tdStyle}>{row.source === "manuel" ? "Manuel" : "Sortie"}</td>
                      <td style={tdStyle}>{row.sourceId}</td>
                      <td style={tdStyle}>{row.date_travail || "-"}</td>
                      <td style={tdStyle}>{row.company_context ? getCompanyLabel(row.company_context) : "-"}</td>
                      <td style={tdStyle}>{row.employe_nom}</td>
                      <td style={tdStyle}>{row.type_travail || "-"}</td>
                      <td style={tdStyle}>{row.presence_text}</td>
                      <td style={tdStyle}>{row.non_payable_text}</td>
                      <td style={tdStyle}>{row.payable_text}</td>
                      <td style={tdStyle}>{row.livraison || "-"}</td>
                      <td style={tdStyle}>{formatMoney(row.total_salaire)}</td>
                      <td style={tdStyle}>{formatMoney(row.total_benefice)}</td>
                      <td style={tdStyle}>{formatMoney(row.total_titan)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="tagora-panel" style={{ margin: 0 }}>
      <div className="tagora-label">{label}</div>
      <div style={{ marginTop: 8, fontSize: 22, fontWeight: 700, color: "#0f172a" }}>{value}</div>
    </div>
  );
}

const tableStyle: React.CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  minWidth: 1100,
};

const thStyle: React.CSSProperties = {
  textAlign: "left",
  padding: "14px 12px",
  borderBottom: "1px solid #e5e7eb",
  fontSize: 14,
  color: "#374151",
  background: "#f9fafb",
};

const tdStyle: React.CSSProperties = {
  padding: "14px 12px",
  borderBottom: "1px solid #e5e7eb",
  fontSize: 14,
  color: "#111827",
};
