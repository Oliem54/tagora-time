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

function fieldText(fields: HistoryFields) {
  if (!fields || Object.keys(fields).length === 0) return "—";
  return Object.entries(fields)
    .map(([key, value]) => `${key}: ${String(value)}`)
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
        <div className="tagora-panel" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.92rem" }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #e2e8f0" }}>
                <th style={{ padding: "10px 12px" }}>Quand</th>
                <th style={{ padding: "10px 12px" }}>Entreprise</th>
                <th style={{ padding: "10px 12px" }}>Action</th>
                <th style={{ padding: "10px 12px" }}>Auteur</th>
                <th style={{ padding: "10px 12px" }}>Avant</th>
                <th style={{ padding: "10px 12px" }}>Après</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                  <td style={{ padding: "10px 12px" }}>{event.recordedAt?.slice(0, 16) ?? "—"}</td>
                  <td style={{ padding: "10px 12px" }}>{event.companyContext ?? "—"}</td>
                  <td style={{ padding: "10px 12px" }}>
                    {event.action} {event.entityTable}
                  </td>
                  <td style={{ padding: "10px 12px" }}>{event.actorName ?? "—"}</td>
                  <td style={{ padding: "10px 12px" }}>{fieldText(event.before)}</td>
                  <td style={{ padding: "10px 12px" }}>{fieldText(event.after)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DirectionFinanceRestrictedScreen>
  );
}
