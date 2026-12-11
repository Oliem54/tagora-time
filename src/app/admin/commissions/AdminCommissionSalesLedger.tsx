"use client";

import { useCallback, useEffect, useState } from "react";
import { commissionsFetch } from "@/app/lib/commissions/commissions-api.client";
import { formatCad, type TargetType } from "@/app/lib/commissions/commissions.shared";
import {
  parseCommissionSalesCsv,
  type CommissionSalesCsvLineError,
  type ParsedSaleCsvRow,
} from "@/app/lib/commissions/sales-ledger.shared";

type SaleLine = {
  id: string;
  kind: string;
  saleDate: string;
  reference: string | null;
  label: string;
  amount: number;
  salesCount: number;
  notes: string | null;
  source: string;
  correctsLineId?: string | null;
  createdAt?: string;
  createdByName?: string | null;
};

type LedgerResponse = {
  ledgerAvailable?: boolean;
  lines?: SaleLine[];
  defaultSaleDate?: string;
  error?: string;
  code?: string;
};

const KIND_LABELS: Record<string, string> = {
  sale: "Vente",
  adjustment: "Ajustement",
  correction: "Correction",
};

export default function AdminCommissionSalesLedger({
  objectiveId,
  targetType,
  onSaved,
}: {
  objectiveId: string;
  targetType: TargetType;
  onSaved: () => Promise<void>;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [lines, setLines] = useState<SaleLine[]>([]);
  const [ledgerAvailable, setLedgerAvailable] = useState(true);
  const [mode, setMode] = useState<"sale" | "adjustment" | "import">("sale");
  const [saleDate, setSaleDate] = useState("");
  const [reference, setReference] = useState("");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [salesCount, setSalesCount] = useState("");
  const [notes, setNotes] = useState("");
  const [correctsLineId, setCorrectsLineId] = useState("");
  const [csv, setCsv] = useState("");
  const [importPreview, setImportPreview] = useState<ParsedSaleCsvRow[] | null>(null);
  const [importErrors, setImportErrors] = useState<CommissionSalesCsvLineError[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const response = await commissionsFetch(
      `/api/direction/commissions/objectives/${objectiveId}/sales`
    );
    const payload = (await response.json().catch(() => ({}))) as LedgerResponse;
    if (!response.ok) {
      setLoadFailed(true);
      setMessage(payload.error || "Impossible de charger le registre.");
    } else {
      setLoadFailed(false);
      setLedgerAvailable(payload.ledgerAvailable !== false);
      setLines(Array.isArray(payload.lines) ? payload.lines : []);
      setSaleDate((current) => current || payload.defaultSaleDate || "");
    }
    setLoading(false);
  }, [objectiveId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submitLine() {
    setSaving(true);
    setMessage("");
    try {
      const response = await commissionsFetch(
        `/api/direction/commissions/objectives/${objectiveId}/sales`,
        {
          method: "POST",
          body: JSON.stringify({
            kind: mode === "adjustment" ? (correctsLineId ? "correction" : "adjustment") : "sale",
            sale_date: saleDate,
            reference,
            label: label || (mode === "adjustment" ? "Ajustement" : "Vente"),
            amount: amount ? Number(amount) : 0,
            sales_count: salesCount ? Number(salesCount) : 0,
            notes,
            corrects_line_id: mode === "adjustment" ? correctsLineId || null : null,
          }),
        }
      );
      const payload = (await response.json().catch(() => ({}))) as LedgerResponse;
      if (!response.ok) throw new Error(payload.error || "Enregistrement impossible.");
      setReference("");
      setLabel("");
      setAmount("");
      setSalesCount("");
      setNotes("");
      setCorrectsLineId("");
      setMessage(mode === "adjustment" ? "Ajustement enregistre." : "Vente enregistree.");
      await load();
      await onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Erreur registre.");
    } finally {
      setSaving(false);
    }
  }

  function prepareImport() {
    const parsed = parseCommissionSalesCsv(csv);
    const known = new Set(
      lines
        .map((line) => line.reference?.trim().toLowerCase())
        .filter((reference): reference is string => Boolean(reference))
    );
    const alreadyRecorded = parsed.rows
      .filter((row) => row.reference && known.has(row.reference.trim().toLowerCase()))
      .map((row) => ({
        line: 0,
        message: `Référence déjà au registre : ${row.reference}.`,
      }));
    const lineErrors = parsed.ok ? alreadyRecorded : [...parsed.lineErrors, ...alreadyRecorded];
    setImportErrors(lineErrors);
    setImportPreview(lineErrors.length === 0 ? parsed.rows : null);
    if (!parsed.ok || lineErrors.length > 0) {
      setMessage(
        parsed.ok
          ? `${lineErrors.length} ligne(s) à corriger avant l'écriture.`
          : parsed.error
      );
      return;
    }
    setMessage(`${parsed.rows.length} vente(s) prête(s). Confirmez avant d'écrire.`);
  }

  async function submitImport() {
    if (!importPreview || importPreview.length === 0) return;
    setSaving(true);
    setMessage("");
    try {
      const response = await commissionsFetch(
        `/api/direction/commissions/objectives/${objectiveId}/sales/import`,
        {
          method: "POST",
          body: JSON.stringify({ csv }),
        }
      );
      const payload = (await response.json().catch(() => ({}))) as LedgerResponse & {
        imported?: number;
      };
      if (!response.ok) throw new Error(payload.error || "Import impossible.");
      setCsv("");
      setImportPreview(null);
      setImportErrors([]);
      setMessage(`${payload.imported ?? 0} vente(s) importée(s).`);
      await load();
      await onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Erreur import.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <p className="ui-text-muted">Chargement du registre de ventes...</p>;
  }

  return (
    <div className="commission-ledger">
      {message ? <p className="ui-text-muted">{message}</p> : null}
      {!ledgerAvailable ? (
        <p className="ui-text-muted">
          Le registre structure n&apos;est pas encore actif sur cette base. La saisie manuelle du
          realise reste disponible.
        </p>
      ) : (
        <>
          <div className="commissions-list-actions">
            <button type="button" className="tagora-dark-outline-action" onClick={() => setMode("sale")}>
              Vente
            </button>
            <button
              type="button"
              className="tagora-dark-outline-action"
              onClick={() => setMode("adjustment")}
            >
              Ajustement
            </button>
            <button
              type="button"
              className="tagora-dark-outline-action"
              onClick={() => setMode("import")}
            >
              Importer
            </button>
          </div>
          {mode === "import" ? (
            <label className="tagora-field">
              <span className="tagora-label">
                CSV : date, reference, libelle, montant, nombre, notes
              </span>
              <textarea
                className="tagora-textarea"
                rows={4}
                value={csv}
                onChange={(event) => {
                  setCsv(event.target.value);
                  setImportPreview(null);
                  setImportErrors([]);
                }}
                placeholder={"date;reference;libelle;montant;nombre;notes"}
              />
              <button
                type="button"
                className="tagora-dark-outline-action"
                disabled={saving || !csv.trim()}
                onClick={prepareImport}
              >
                Vérifier le fichier
              </button>
              <p className="ui-text-muted">
                Modèle : date;reference;libelle;montant;nombre;notes. Cet import écrit des ventes.
                Un ajustement ou une correction du réalisé se saisit dans Ajustement.
              </p>
              {importErrors.length > 0 ? (
                <ul>
                  {importErrors.map((error) => (
                    <li key={`${error.line}-${error.message}`}>
                      {error.line > 0 ? `Ligne ${error.line} : ` : ""}
                      {error.message}
                    </li>
                  ))}
                </ul>
              ) : null}
              {importPreview ? (
                <table>
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Date</th>
                      <th>Référence</th>
                      <th>Libellé</th>
                      <th>Montant</th>
                      <th>Nombre</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importPreview.map((row, index) => (
                      <tr key={`${index}-${row.saleDate}-${row.label}`}>
                        <td>Vente</td>
                        <td>{row.saleDate}</td>
                        <td>{row.reference || "—"}</td>
                        <td>{row.label}</td>
                        <td>{formatCad(row.amount)}</td>
                        <td>{row.salesCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              <button
                type="button"
                className="tagora-dark-action"
                disabled={saving || !importPreview}
                onClick={() => void submitImport()}
              >
                {saving ? "Import..." : "Confirmer l'importation"}
              </button>
            </label>
          ) : (
            <div className="commissions-form-grid">
              <label className="tagora-field">
                <span className="tagora-label">Date</span>
                <input
                  type="date"
                  className="tagora-input"
                  value={saleDate}
                  onChange={(event) => setSaleDate(event.target.value)}
                />
              </label>
              <label className="tagora-field">
                <span className="tagora-label">Reference</span>
                <input
                  className="tagora-input"
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                />
              </label>
              <label className="tagora-field">
                <span className="tagora-label">Libelle</span>
                <input
                  className="tagora-input"
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                />
              </label>
              {targetType === "amount" || mode === "adjustment" ? (
                <label className="tagora-field">
                  <span className="tagora-label">Montant (CAD)</span>
                  <input
                    type="number"
                    step="0.01"
                    className="tagora-input"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                  />
                </label>
              ) : null}
              {targetType === "sales_count" || mode === "adjustment" ? (
                <label className="tagora-field">
                  <span className="tagora-label">Nombre</span>
                  <input
                    type="number"
                    step="1"
                    className="tagora-input"
                    value={salesCount}
                    onChange={(event) => setSalesCount(event.target.value)}
                  />
                </label>
              ) : null}
              <label className="tagora-field commissions-form-span-2">
                <span className="tagora-label">
                  {mode === "adjustment" ? "Motif" : "Notes"}
                </span>
                <input
                  className="tagora-input"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                />
              </label>
              {mode === "adjustment" ? (
                <label className="tagora-field commissions-form-span-2">
                  <span className="tagora-label">Corrige la ligne</span>
                  <select
                    className="tagora-input"
                    value={correctsLineId}
                    onChange={(event) => setCorrectsLineId(event.target.value)}
                  >
                    <option value="">Ajustement libre</option>
                    {lines.map((line) => (
                      <option key={line.id} value={line.id}>
                        {line.saleDate} · {line.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <div className="commissions-form-actions commissions-form-span-2">
                <button
                  type="button"
                  className="tagora-dark-action"
                  disabled={saving}
                  onClick={() => void submitLine()}
                >
                  {saving ? "Enregistrement..." : "Enregistrer"}
                </button>
              </div>
            </div>
          )}
          {lines.length === 0 ? (
            <p className="ui-text-muted">
              {loadFailed ? "Le registre n'a pas pu être chargé." : "Aucune ligne de vente."}
            </p>
          ) : (
            <ul className="commission-ledger-lines">
              {lines.map((line) => {
                const corrected = line.correctsLineId
                  ? lines.find((item) => item.id === line.correctsLineId)
                  : null;
                const enteredAt = line.createdAt ? new Date(line.createdAt) : null;
                const enteredLabel =
                  enteredAt && !Number.isNaN(enteredAt.getTime())
                    ? enteredAt.toLocaleString("fr-CA", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })
                    : "";
                return (
                <li key={line.id}>
                  <strong>{KIND_LABELS[line.kind] ?? line.kind}</strong> · {line.saleDate} ·{" "}
                  {line.label}
                  {line.reference ? ` · ${line.reference}` : ""} ·{" "}
                  {targetType === "sales_count" && line.amount === 0
                    ? `${line.salesCount} vente(s)`
                    : formatCad(line.amount)}
                  {line.notes ? ` · ${line.notes}` : ""}
                  {enteredLabel ? ` · saisi ${enteredLabel}` : ""}
                  {line.createdByName ? ` par ${line.createdByName}` : ""}
                  {line.correctsLineId
                    ? ` · corrige ${corrected?.reference || corrected?.label || "une ligne du registre"}`
                    : ""}
                </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      <style jsx>{`
        .commission-ledger {
          display: grid;
          gap: 10px;
          margin-top: 8px;
        }
        .commission-ledger-lines {
          margin: 0;
          padding-left: 18px;
          display: grid;
          gap: 6px;
        }
      `}</style>
    </div>
  );
}
