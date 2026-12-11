"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AccessNotice from "@/app/components/AccessNotice";
import DirectionFinanceRestrictedScreen from "@/app/components/direction/DirectionFinanceRestrictedScreen";
import { supabase } from "@/app/lib/supabase/client";
import { useCurrentAccess } from "@/app/hooks/useCurrentAccess";
import { civilDateIso, firstCivilDayOfMonthIso } from "@/app/lib/datetime/civil-date.shared";
import { financeDataUnavailable } from "@/app/lib/finance/finance-load.shared";
import { getCompanyLabel } from "@/app/lib/account-requests.shared";

type OperationalTimeRow = {
  id: string;
  company_context: string | null;
  employe_nom: string | null;
  first_work_date: string | null;
  last_work_date: string | null;
  total_hours: number;
};

function todayIso() {
  return civilDateIso(new Date());
}

function firstDayOfMonthIso() {
  return firstCivilDayOfMonthIso(new Date());
}

function toNumber(value: unknown) {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function formatHours(value: number) {
  return `${value.toFixed(2)} h`;
}

function companyLabel(value: string | null) {
  if (value === "oliem_solutions" || value === "titan_produits_industriels") {
    return getCompanyLabel(value);
  }
  return value ?? "—";
}

/** Plafond affichage ; requete filtree par periode cote serveur. */
const OPERATIONAL_QUERY_LIMIT = 2000;

export default function DirectionPaieCompagniesOperationalPage() {
  const { user, loading: accessLoading, hasPermission } = useCurrentAccess();
  const [rows, setRows] = useState<OperationalTimeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [dateFrom, setDateFrom] = useState(firstDayOfMonthIso());
  const [dateTo, setDateTo] = useState(todayIso());
  const [rowCapReached, setRowCapReached] = useState(false);

  const blocked = !accessLoading && !!user && !hasPermission("terrain");

  const loadRows = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    setRowCapReached(false);

    let query = supabase
      .from("direction_payroll_operational_summary")
      .select("company_context, employe_id, employe_nom, first_work_date, last_work_date, total_hours")
      .order("last_work_date", { ascending: false });

    if (dateFrom) {
      query = query.gte("last_work_date", dateFrom);
    }
    if (dateTo) {
      query = query.lte("first_work_date", dateTo);
    }

    const { data, error } = await query.limit(OPERATIONAL_QUERY_LIMIT);

    if (error) {
      setRows([]);
      setErrorMessage(error.message);
      setRowCapReached(false);
      setLoading(false);
      return;
    }

    const mapped = (data ?? []).map((row: Record<string, unknown>) => ({
      id: `${String(row.company_context ?? "sans-entreprise")}:${String(row.employe_id ?? row.employe_nom ?? "sans-employe")}`,
      company_context: typeof row.company_context === "string" ? row.company_context : null,
      employe_nom: typeof row.employe_nom === "string" ? row.employe_nom : null,
      first_work_date: typeof row.first_work_date === "string" ? row.first_work_date : null,
      last_work_date: typeof row.last_work_date === "string" ? row.last_work_date : null,
      total_hours: toNumber(row.total_hours),
    }));

    setRows(mapped);
    setRowCapReached(mapped.length >= OPERATIONAL_QUERY_LIMIT);
    setLoading(false);
  }, [dateFrom, dateTo]);

  useEffect(() => {
    if (blocked || accessLoading) return;
    void loadRows();
  }, [accessLoading, blocked, loadRows]);

  const totalHours = useMemo(
    () => rows.reduce((sum, row) => sum + row.total_hours, 0),
    [rows]
  );

  if (accessLoading || (!blocked && loading)) {
    return (
      <DirectionFinanceRestrictedScreen
        title="Repartition Oliem / Titan — vue Direction"
        adminHref="/admin/paie-compagnies"
      >
        <AccessNotice description="Chargement des heures..." />
      </DirectionFinanceRestrictedScreen>
    );
  }

  if (blocked) {
    return (
      <DirectionFinanceRestrictedScreen
        title="Repartition Oliem / Titan — vue Direction"
        adminHref="/admin/paie-compagnies"
      >
        <AccessNotice description="La permission terrain est requise." />
      </DirectionFinanceRestrictedScreen>
    );
  }

  return (
    <DirectionFinanceRestrictedScreen
      title="Repartition Oliem / Titan — vue Direction"
      adminHref="/admin/paie-compagnies"
      operationalTitle="Heures par compagnie (repartition Oliem / Titan, sans montants)"
    >
      {errorMessage ? (
        <AccessNotice title="Données indisponibles" description={financeDataUnavailable(errorMessage)} />
      ) : (
        <>
          <div className="tagora-panel" style={{ marginBottom: 18, padding: 16 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "end" }}>
              <label className="tagora-field">
                <span className="tagora-label">Du</span>
                <input
                  type="date"
                  className="tagora-input"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                />
              </label>
              <label className="tagora-field">
                <span className="tagora-label">Au</span>
                <input
                  type="date"
                  className="tagora-input"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="tagora-dark-outline-action"
                onClick={() => void loadRows()}
              >
                Actualiser
              </button>
              <div className="tagora-panel-muted" style={{ padding: 14 }}>
                <div className="tagora-label">Total heures</div>
                <div style={{ marginTop: 6, fontSize: 22, fontWeight: 800 }}>
                  {formatHours(totalHours)}
                </div>
              </div>
            </div>
            <p className="tagora-note" style={{ marginTop: 12, marginBottom: 0 }}>
              Heures déjà validées, séparées par entreprise. Aucun montant n&apos;est affiché.
            </p>
            {rowCapReached ? (
              <p className="tagora-note" style={{ marginTop: 12, marginBottom: 0 }}>
                Affichage limite a {OPERATIONAL_QUERY_LIMIT} lignes pour cette periode. Les
                totaux peuvent etre incomplets : affinez la periode si necessaire.
              </p>
            ) : null}
          </div>

          <div className="tagora-panel" style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.92rem" }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "10px 12px" }}>Entreprise</th>
                  <th style={{ padding: "10px 12px" }}>Employe</th>
                  <th style={{ padding: "10px 12px" }}>Début</th>
                  <th style={{ padding: "10px 12px" }}>Fin</th>
                  <th style={{ padding: "10px 12px" }}>Heures</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ padding: 16, color: "#64748b" }}>
                      Aucune ligne sur la periode.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr key={String(row.id)} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ padding: "10px 12px" }}>
                        {companyLabel(row.company_context)}
                      </td>
                      <td style={{ padding: "10px 12px" }}>{row.employe_nom ?? "—"}</td>
                      <td style={{ padding: "10px 12px" }}>{row.first_work_date ?? "—"}</td>
                      <td style={{ padding: "10px 12px" }}>{row.last_work_date ?? "—"}</td>
                      <td style={{ padding: "10px 12px", fontWeight: 700 }}>
                        {formatHours(row.total_hours)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </DirectionFinanceRestrictedScreen>
  );
}
