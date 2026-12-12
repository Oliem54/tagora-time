"use client";

import { useEffect, useState } from "react";
import AccessNotice from "@/app/components/AccessNotice";
import DirectionFinanceRestrictedScreen from "@/app/components/direction/DirectionFinanceRestrictedScreen";
import { hororaNexusSessionRequestInit } from "@/app/lib/auth/horora-nexus-session.client";

type HistoryFields = Record<string, unknown> | null;

type HistoryEvent = {
  id: string;
  recordedAt: string | null;
  companyContext: string | null;
  entityTable: string;
  entityId: string;
  action: string;
  actorName: string | null;
  before: HistoryFields;
  after: HistoryFields;
};

const ACTION_LABELS: Record<string, string> = {
  insert: "Création",
  update: "Modification",
  delete: "Suppression",
};

const ENTITY_LABELS: Record<string, string> = {
  sales_objectives: "Objectif",
  commission_rules: "Règle",
  commission_entries: "Entrée",
  commission_sale_lines: "Ligne de vente",
};

const FIELD_LABELS: Record<string, string> = {
  company_context: "Entreprise",
  status: "Statut",
  amount: "Montant",
  label: "Libellé",
  kind: "Type",
  sales_count: "Ventes",
  rule_type: "Règle",
  target_type: "Cible",
};

function companyLabel(value: string | null) {
  if (value === "oliem_solutions") return "Oliem Solutions";
  if (value === "titan_produits_industriels") return "Titan Produits Industriels";
  return value || "—";
}

function formatWhen(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 16);
  return new Intl.DateTimeFormat("fr-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function fieldText(fields: HistoryFields) {
  if (!fields || Object.keys(fields).length === 0) return "—";
  return Object.entries(fields)
    .map(([key, value]) => {
      const label = FIELD_LABELS[key] ?? key;
      const shown = key === "company_context" ? companyLabel(value == null ? null : String(value)) : String(value);
      return `${label} : ${shown}`;
    })
    .join(" · ");
}

export default function FinanceHistoryPage() {
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [events, setEvents] = useState<HistoryEvent[]>([]);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/direction/finances/historique", hororaNexusSessionRequestInit())
      .then(async (response) => {
        const payload = (await response.json().catch(() => ({}))) as {
          available?: boolean;
          events?: HistoryEvent[];
          error?: string;
        };
        if (cancelled) return;
        if (!response.ok) {
          setErrorMessage(payload.error || "Historique indisponible.");
          setEvents([]);
          setLoading(false);
          return;
        }
        setAvailable(payload.available !== false);
        setEvents(Array.isArray(payload.events) ? payload.events : []);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setErrorMessage("Historique indisponible.");
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <DirectionFinanceRestrictedScreen
      title="Historique financier"
      adminHref="/admin/commissions"
      operationalTitle="Changements futurs de commissions, sans reconstitution du passé"
    >
      {loading ? (
        <AccessNotice description="Chargement de l'historique..." />
      ) : errorMessage ? (
        <AccessNotice title="Historique indisponible" description={errorMessage} />
      ) : !available ? (
        <AccessNotice
          title="Historique non activé"
          description="Aucun changement passé n'est inventé. L'historique commencera après activation de la trace."
        />
      ) : events.length === 0 ? (
        <AccessNotice description="Aucun changement financier enregistré." />
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 12, minWidth: 0 }}>
          {events.map((event) => (
            <li
              key={event.id}
              className="tagora-panel"
              style={{ padding: "14px 16px", minWidth: 0, overflowWrap: "anywhere" }}
            >
              <p style={{ margin: "0 0 10px", fontWeight: 700 }}>
                {ACTION_LABELS[event.action] ?? event.action}
                {" · "}
                {ENTITY_LABELS[event.entityTable] ?? event.entityTable}
              </p>
              <dl
                style={{
                  margin: 0,
                  display: "grid",
                  gridTemplateColumns: "minmax(88px, 120px) minmax(0, 1fr)",
                  gap: "6px 12px",
                  fontSize: "0.92rem",
                }}
              >
                <dt style={{ color: "#64748b" }}>Quand</dt>
                <dd style={{ margin: 0 }}>{formatWhen(event.recordedAt)}</dd>
                <dt style={{ color: "#64748b" }}>Entreprise</dt>
                <dd style={{ margin: 0 }}>{companyLabel(event.companyContext)}</dd>
                <dt style={{ color: "#64748b" }}>Auteur</dt>
                <dd style={{ margin: 0 }}>{event.actorName ?? "—"}</dd>
                <dt style={{ color: "#64748b" }}>Avant</dt>
                <dd style={{ margin: 0 }}>{fieldText(event.before)}</dd>
                <dt style={{ color: "#64748b" }}>Après</dt>
                <dd style={{ margin: 0 }}>{fieldText(event.after)}</dd>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </DirectionFinanceRestrictedScreen>
  );
}
