"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import DirectionFinancePhase2Notice from "@/app/components/admin/DirectionFinancePhase2Notice";
import { hasFinanceModuleAccess } from "@/app/lib/auth/admin-finance";
import HeaderTagora from "@/app/components/HeaderTagora";
import AccessNotice from "@/app/components/AccessNotice";
import { supabase } from "@/app/lib/supabase/client";
import { useCurrentAccess } from "@/app/hooks/useCurrentAccess";
import { financeDataUnavailable } from "@/app/lib/finance/finance-load.shared";
import { civilDateIso, firstCivilDayOfMonthIso } from "@/app/lib/datetime/civil-date.shared";

type PaymentStatus = "paye" | "non_paye" | "";

type FacturationTitanRow = {
  id: string | number;
  employe_nom: string | null;
  date_travail: string | null;
  duree_heures: number | null;
  payable_minutes: number | null;
  temps_presence: string | null;
  temps_payable: string | null;
  temps_non_payable: string | null;
  type_travail: string | null;
  statut_paiement_titan: string | null;
  taux_salaire_h: number | null;
  marge_h: number | null;
  total_salaire: number | null;
  total_benefice: number | null;
  total_titan: number | null;
};

function toNumber(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizePaymentStatus(value: unknown): PaymentStatus {
  if (value === "paye") return "paye";
  if (value === "non_paye") return "non_paye";
  return "";
}

function todayIso() {
  return civilDateIso(new Date());
}

function firstDayOfMonthIso() {
  return firstCivilDayOfMonthIso(new Date());
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("fr-CA", {
    style: "currency",
    currency: "CAD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatHours(value: number) {
  return `${value.toFixed(2)} h`;
}

function getPayableHours(row: FacturationTitanRow) {
  return row.payable_minutes != null && row.payable_minutes > 0
    ? row.payable_minutes / 60
    : toNumber(row.duree_heures);
}

export default function FacturationTitanPage() {
  const { user, loading: accessLoading, hasPermission } = useCurrentAccess();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<FacturationTitanRow[]>([]);
  const [dateDebut, setDateDebut] = useState(firstDayOfMonthIso());
  const [dateFin, setDateFin] = useState(todayIso());

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const { data, error: fetchError } = await supabase
        .from("temps_titan")
        .select("id, employe_nom, date_travail, duree_heures, payable_minutes, temps_presence, temps_payable, temps_non_payable, type_travail, statut_paiement_titan, taux_salaire_h, marge_h, total_salaire, total_benefice, total_titan")
        .order("date_travail", { ascending: false })
        .order("id", { ascending: false });

      if (fetchError) throw fetchError;

      setRows((data ?? []).map((row) => ({
        ...row,
        duree_heures: toNumber(row.duree_heures),
        payable_minutes: toNumber(row.payable_minutes),
        temps_presence: typeof row.temps_presence === "string" ? row.temps_presence : null,
        temps_payable: typeof row.temps_payable === "string" ? row.temps_payable : null,
        temps_non_payable:
          typeof row.temps_non_payable === "string" ? row.temps_non_payable : null,
        taux_salaire_h: toNumber(row.taux_salaire_h),
        marge_h: toNumber(row.marge_h),
        total_salaire: toNumber(row.total_salaire),
        total_benefice: toNumber(row.total_benefice),
        total_titan: toNumber(row.total_titan),
        statut_paiement_titan: normalizePaymentStatus(row.statut_paiement_titan),
      })));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Erreur de chargement.");
    } finally {
      setLoading(false);
    }
  }, []);

  const canAccessFinance = hasFinanceModuleAccess(user, hasPermission);

  useEffect(() => {
    if (accessLoading) return;
    if (!user) return;
    if (!canAccessFinance) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLoading(false);
      return;
    }
    void loadData();
  }, [accessLoading, canAccessFinance, loadData, user]);

  const filteredRows = useMemo(() => {
    return rows.filter((row) => {
      return (!dateDebut || (row.date_travail && row.date_travail >= dateDebut)) && (!dateFin || (row.date_travail && row.date_travail <= dateFin));
    });
  }, [dateDebut, dateFin, rows]);

  const totals = useMemo(() => {
    const totalHeuresTitan = filteredRows.reduce(
      (sum, row) => sum + getPayableHours(row),
      0
    );
    const totalSalaire = filteredRows.reduce((sum, row) => sum + toNumber(row.total_salaire), 0);
    const totalBenefice = filteredRows.reduce((sum, row) => sum + toNumber(row.total_benefice), 0);
    const totalTitan = filteredRows.reduce((sum, row) => sum + toNumber(row.total_titan), 0);
    const totalPaye = filteredRows.filter((row) => row.statut_paiement_titan === "paye").reduce((sum, row) => sum + toNumber(row.total_titan), 0);
    const totalNonPaye = filteredRows.filter((row) => row.statut_paiement_titan !== "paye").reduce((sum, row) => sum + toNumber(row.total_titan), 0);

    return { totalHeuresTitan, totalSalaire, totalBenefice, totalTitan, totalPaye, totalNonPaye };
  }, [filteredRows]);

  if (accessLoading || loading) {
    return (
      <div className="page-container">
        <HeaderTagora title="Refacturation intercompagnies" subtitle="Synthese des montants a refacturer entre Oliem et Titan" />
        <AccessNotice description="Verification des acces terrain et chargement de la refacturation intercompagnies en cours." />
      </div>
    );
  }

  if (!user) {
    return null;
  }

  if (!canAccessFinance) {
    return (
      <div className="page-container">
        <HeaderTagora title="Refacturation intercompagnies" subtitle="Synthese des montants a refacturer entre Oliem et Titan" />
        <AccessNotice description="Acces reserve au role admin ou a la permission terrain. La refacturation intercompagnies reste masquee." />
      </div>
    );
  }

  return (
    <div className="page-container">
      <DirectionFinancePhase2Notice
        moduleName="Refacturation intercompagnies"
        adminHref="/admin/facturation-titan"
      />
      <HeaderTagora title="Refacturation intercompagnies" subtitle="Synthese des montants a refacturer entre Oliem et Titan" />

      {error ? (
        <div style={{ marginTop: 24 }}>
          <AccessNotice title="Données indisponibles" description={financeDataUnavailable(error)} />
        </div>
      ) : null}

      <div className="tagora-panel" style={{ marginTop: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
          <div>
            <h2 className="section-title" style={{ marginBottom: 8 }}>Synthese refacturation intercompagnies</h2>
            <p className="tagora-note">Vue consolidee des elements a facturer sur la periode.</p>
          </div>
          <div className="actions-row">
            <input type="date" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} className="tagora-input" />
            <input type="date" value={dateFin} onChange={(e) => setDateFin(e.target.value)} className="tagora-input" />
            <button type="button" onClick={() => void loadData()} className="tagora-dark-outline-action">Actualiser</button>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginTop: 18 }}>
          <StatCard label="Total payable" value={error ? "—" : formatHours(totals.totalHeuresTitan)} />
          <StatCard label="Total salaire" value={error ? "—" : formatMoney(totals.totalSalaire)} />
          <StatCard label="Total benefice" value={error ? "—" : formatMoney(totals.totalBenefice)} />
          <StatCard label="Total a refacturer" value={error ? "—" : formatMoney(totals.totalTitan)} />
          <StatCard label="Total paye" value={error ? "—" : formatMoney(totals.totalPaye)} />
          <StatCard label="Total non paye" value={error ? "—" : formatMoney(totals.totalNonPaye)} />
        </div>
      </div>

      <div className="tagora-panel" style={{ marginTop: 24 }}>
        <h2 className="section-title" style={{ marginBottom: 18 }}>Detail des entrees intercompagnies</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={thStyle}>ID</th>
                <th style={thStyle}>Date</th>
                <th style={thStyle}>Employe</th>
                <th style={thStyle}>Type</th>
                <th style={thStyle}>Presence</th>
                <th style={thStyle}>Non paye</th>
                <th style={thStyle}>Payable</th>
                <th style={thStyle}>Salaire/h</th>
                <th style={thStyle}>Marge</th>
                <th style={thStyle}>Total salaire</th>
                <th style={thStyle}>Total benefice</th>
                <th style={thStyle}>Total a refacturer</th>
                <th style={thStyle}>Statut</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <tr><td style={tdStyle} colSpan={13}>{error ? financeDataUnavailable(error) : "Aucune donnée sur la période."}</td></tr>
              ) : (
                filteredRows.map((row) => (
                  <tr key={row.id}>
                    <td style={tdStyle}>{row.id}</td>
                    <td style={tdStyle}>{row.date_travail || "-"}</td>
                    <td style={tdStyle}>{row.employe_nom || "-"}</td>
                    <td style={tdStyle}>{row.type_travail || "-"}</td>
                    <td style={tdStyle}>{row.temps_presence || "-"}</td>
                    <td style={tdStyle}>{row.temps_non_payable || "0 min"}</td>
                    <td style={tdStyle}>{row.temps_payable || formatHours(getPayableHours(row))}</td>
                    <td style={tdStyle}>{formatMoney(toNumber(row.taux_salaire_h))}</td>
                    <td style={tdStyle}>{formatMoney(toNumber(row.marge_h))}</td>
                    <td style={tdStyle}>{formatMoney(toNumber(row.total_salaire))}</td>
                    <td style={tdStyle}>{formatMoney(toNumber(row.total_benefice))}</td>
                    <td style={tdStyle}>{formatMoney(toNumber(row.total_titan))}</td>
                    <td style={tdStyle}>{row.statut_paiement_titan || "-"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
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
