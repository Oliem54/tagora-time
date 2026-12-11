"use client";

import { useCallback, useEffect, useState } from "react";
import { useCurrentAccess } from "@/app/hooks/useCurrentAccess";
import { hororaNexusSessionRequestInit } from "@/app/lib/auth/horora-nexus-session.client";
import HororaAppShell from "@/app/components/horora/HororaAppShell";
import SectionCard from "@/app/components/ui/SectionCard";
import AppCard from "@/app/components/ui/AppCard";
import InfoRow from "@/app/components/ui/InfoRow";
import OperationProofsPanel from "@/app/components/proofs/OperationProofsPanel";

type ServiceCaseRow = {
  id: string;
  livraison_id: number | null;
  incident_id: string | null;
  status: string | null;
  summary: string | null;
  created_at: string | null;
};

export default function DirectionSavPage() {
  const { user, loading: accessLoading, hasPermission } = useCurrentAccess();
  const [cases, setCases] = useState<ServiceCaseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState("");
  const [selectedCaseId, setSelectedCaseId] = useState<string>("");
  const canUseLivraisons = hasPermission("livraisons");

  const loadCases = useCallback(async () => {
    setLoading(true);
    const response = await fetch("/api/direction/sav", hororaNexusSessionRequestInit());
    const payload = (await response.json().catch(() => ({}))) as {
      tickets?: ServiceCaseRow[];
      error?: string;
    };
    if (!response.ok) {
      setCases([]);
      setFeedback(payload.error ?? "Impossible de charger les tickets SAV.");
    } else {
      const rows = payload.tickets ?? [];
      setCases(rows);
      setFeedback("");
      setSelectedCaseId((current) => current || rows[0]?.id || "");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (accessLoading || !user || !canUseLivraisons) return;
    const timer = window.setTimeout(() => {
      void loadCases();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [accessLoading, canUseLivraisons, loadCases, user]);

  if (accessLoading) {
    return (
      <HororaAppShell workspace="direction" active="sav" title="SAV" subtitle="Tickets et preuves.">
        <SectionCard title="Chargement" subtitle="Tickets en cours." />
      </HororaAppShell>
    );
  }

  if (!user || !canUseLivraisons) {
    return (
      <HororaAppShell workspace="direction" active="sav" title="SAV" subtitle="Tickets et preuves.">
        <SectionCard title="Accès réservé" subtitle="La permission livraisons est requise." />
      </HororaAppShell>
    );
  }

  if (loading) {
    return (
      <HororaAppShell workspace="direction" active="sav" title="SAV" subtitle="Tickets et preuves.">
        <SectionCard title="Chargement" subtitle="Tickets en cours." />
      </HororaAppShell>
    );
  }

  const selectedCase = cases.find((item) => item.id === selectedCaseId) ?? null;

  async function saveStatus(status: string) {
    if (!selectedCase) return;
    const response = await fetch(
      `/api/direction/sav/${selectedCase.id}`,
      hororaNexusSessionRequestInit({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      })
    );
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      setFeedback(payload.error ?? "Statut non enregistré.");
      return;
    }
    setFeedback("");
    await loadCases();
  }

  return (
    <HororaAppShell workspace="direction" active="sav" title="SAV" subtitle="Un ticket, ses preuves, puis le retour à la liste.">
      <div className="ui-stack-lg">
        {feedback ? <SectionCard title="Lecture" subtitle={feedback} tone="muted" /> : null}
        {cases.length === 0 ? (
          <section className="horora-today-hero">
            <p className="horora-today-kicker">SAV</p>
            <h2>Aucun ticket</h2>
            <p>Les demandes de service apparaîtront ici. Aucune sélection n&apos;est demandée tant que la liste est vide.</p>
          </section>
        ) : (
        <div className="horora-sav-layout">
          <SectionCard title="Tickets" subtitle="Demandes de service.">
            {cases.length === 0 ? (
              <AppCard tone="muted">
                <p className="ui-text-muted" style={{ margin: 0 }}>Aucun ticket SAV.</p>
              </AppCard>
            ) : (
              <div className="ui-stack-sm">
                {cases.map((serviceCase) => (
                  <AppCard
                    key={serviceCase.id}
                    className="ui-stack-xs"
                    style={{
                      cursor: "pointer",
                      borderColor: serviceCase.id === selectedCaseId ? "var(--ui-color-primary)" : undefined,
                    }}
                    onClick={() => setSelectedCaseId(serviceCase.id)}
                  >
                    <div className="ui-eyebrow">Ticket #{serviceCase.id.slice(0, 8)}</div>
                    <div style={{ fontWeight: 700 }}>{serviceCase.summary || "Demande SAV"}</div>
                    <div className="ui-text-muted">Livraison: {serviceCase.livraison_id ?? "-"}</div>
                  </AppCard>
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard title="Detail ticket" subtitle="Preuves par ticket.">
            {!selectedCase ? (
              <AppCard tone="muted">
                <p className="ui-text-muted" style={{ margin: 0 }}>
                  Choisissez un ticket dans la liste pour ouvrir ses preuves.
                </p>
              </AppCard>
            ) : (
              <div className="ui-stack-md">
                <div className="ui-grid-2">
                  <InfoRow label="Ticket" value={`#${selectedCase.id}`} compact />
                  <InfoRow label="Statut" value={selectedCase.status || "-"} compact />
                  <InfoRow label="Livraison" value={String(selectedCase.livraison_id ?? "-")} compact />
                  <InfoRow label="Incident" value={selectedCase.incident_id || "-"} compact />
                </div>
                <label className="ui-stack-xs">
                  <span className="ui-eyebrow">Statut</span>
                  <select
                    className="tagora-input"
                    value={selectedCase.status ?? "draft"}
                    onChange={(event) => void saveStatus(event.target.value)}
                  >
                    {selectedCase.status === "sent_to_odoo" ? (
                      <option value="sent_to_odoo">Déjà transmis</option>
                    ) : null}
                    <option value="draft">Brouillon</option>
                    <option value="queued">En file</option>
                    <option value="failed">Échec</option>
                    <option value="closed">Fermé</option>
                  </select>
                </label>
                <OperationProofsPanel
                  moduleSource="service_case"
                  sourceId={selectedCase.id}
                  categorieParDefaut="preuve_sav"
                  titre="Preuves SAV (photos, documents, vocal, signature)"
                  commentairePlaceholder="Commentaire ticket SAV"
                />
              </div>
            )}
          </SectionCard>
        </div>
        )}
      </div>
    </HororaAppShell>
  );
}
