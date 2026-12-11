"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import FeedbackMessage from "@/app/components/FeedbackMessage";
import HororaActionConfirm, {
  type HororaActionConfirmState,
} from "@/app/components/horora/HororaActionConfirm";
import HeaderTagora from "@/app/components/HeaderTagora";
import { DataTable, DataTableCell, DataTableRow } from "@/app/components/ui/DataTable";
import StatusBadge from "@/app/components/ui/StatusBadge";
import {
  getCompanyLabel,
  type AccountRequestCompany,
} from "@/app/lib/account-requests.shared";
import { formatFonctionsLabels } from "@/app/lib/employee-fonctions.shared";
import {
  hororaNexusSessionRequestInit,
  redirectToNexusLoginIfUnauthenticated,
} from "@/app/lib/auth/horora-nexus-session.client";

type EmployeListRow = {
  id: number;
  nom: string | null;
  courriel: string | null;
  telephone: string | null;
  actif: boolean | null;
  primary_company: AccountRequestCompany | null;
  fonctions?: string[] | null;
  fonction_autre?: string | null;
  workStatusTag?: "available" | "long_leave" | "sick" | "indefinite";
  workStatusLabel?: string | null;
};

type StatusFilter = "active" | "inactive" | "all";

export default function Page() {
  const [employes, setEmployes] = useState<EmployeListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState<number | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<HororaActionConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<"success" | "error" | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [search, setSearch] = useState("");

  const fetchEmployes = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    setMessage("");
    setMessageType(null);

    try {
      const params = new URLSearchParams();
      params.set("status", statusFilter);

      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 45_000);

      let res: Response;
      try {
        res = await fetch(
          `/api/direction/ressources/employes?${params.toString()}`,
          hororaNexusSessionRequestInit({ signal: ac.signal })
        );
      } finally {
        clearTimeout(t);
      }

      if (redirectToNexusLoginIfUnauthenticated(res.status)) {
        setEmployes([]);
        return;
      }

      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        employees?: EmployeListRow[];
        error?: string;
        code?: string;
      };

      if (!res.ok || json.success === false) {
        let err = typeof json.error === "string" ? json.error : "Erreur de chargement.";
        if (json.code === "MFA_AAL2_REQUIRED") {
          err =
            "Vérification en deux étapes requise. Complétez le MFA (/auth/mfa/verify), puis actualisez cette page.";
        }
        setMessage(err);
        setMessageType("error");
        setLoadFailed(true);
        return;
      }

      setEmployes(json.employees ?? []);
    } catch (e) {
      const aborted = e instanceof Error && e.name === "AbortError";
      setMessage(
        aborted
          ? "Le chargement a pris trop de temps. Réessayez ou vérifiez le serveur."
          : "Impossible de joindre le serveur. Vérifiez la connexion et que `npm run dev` est actif."
      );
      setMessageType("error");
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void fetchEmployes();
  }, [fetchEmployes]);

  async function callActivation(id: number, action: "activate" | "deactivate") {
    setActionId(id);
    setMessage("");
    setMessageType(null);

    const res = await fetch(
      `/api/direction/ressources/employes/${id}/activation`,
      hororaNexusSessionRequestInit({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      })
    );

    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      message?: string;
      error?: string;
    };

    setActionId(null);

    if (!res.ok || json.success === false) {
      setMessage(typeof json.error === "string" ? json.error : "Action impossible.");
      setMessageType("error");
      return;
    }

    setMessage(typeof json.message === "string" ? json.message : "OK.");
    setMessageType("success");
    await fetchEmployes();
  }

  function handleDeactivate(id: number) {
    setPendingConfirm({
      title: "Désactiver cet employé ?",
      detail:
        "Il ne pourra plus utiliser le portail, mais son historique sera conservé.",
      confirmLabel: "Confirmer",
      run: () => callActivation(id, "deactivate"),
    });
  }

  function handleReactivate(id: number) {
    setPendingConfirm({
      title: "Réactiver cette fiche ?",
      detail:
        "L'accès au portail redevient possible seulement si le compte lié est déjà autorisé.",
      confirmLabel: "Confirmer",
      run: () => callActivation(id, "activate"),
    });
  }

  async function handleArchiveDelete(id: number, confirmed = false) {
    if (!confirmed) {
      setPendingConfirm({
        title: "Supprimer cette fiche employé ?",
        detail:
          "• Si des données sont liées (horodateur, livraisons, etc.), la fiche sera désactivée et l'historique conservé.\n• Sinon, la fiche sera supprimée définitivement.\n\nCette action ne supprime pas le compte portail Auth associé.",
        confirmLabel: "Supprimer",
        run: () => handleArchiveDelete(id, true),
      });
      return;
    }

    setActionId(id);
    setMessage("");
    setMessageType(null);

    const res = await fetch(
      `/api/direction/ressources/employes/${id}`,
      hororaNexusSessionRequestInit({ method: "DELETE" })
    );

    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      message?: string;
      error?: string;
      softDeleted?: boolean;
      deleted?: boolean;
    };

    setActionId(null);

    if (!res.ok || json.success === false) {
      setMessage(typeof json.error === "string" ? json.error : "Action impossible.");
      setMessageType("error");
      return;
    }

    setMessage(typeof json.message === "string" ? json.message : "OK.");
    setMessageType("success");
    await fetchEmployes();
  }

  const isActiveRow = (item: EmployeListRow) => item.actif === true;

  const displayedEmployes = useMemo(() => {
    const t = search.trim().toLowerCase();
    if (!t) return employes;
    return employes.filter((r) => {
      const nom = (r.nom ?? "").toLowerCase();
      const mail = (r.courriel ?? "").toLowerCase();
      return nom.includes(t) || mail.includes(t);
    });
  }, [employes, search]);

  function workStatusBadge(item: EmployeListRow) {
    if (!item.workStatusTag || item.workStatusTag === "available") {
      return null;
    }
    const label =
      item.workStatusTag === "sick"
        ? "Maladie"
        : item.workStatusTag === "indefinite"
          ? "Retour indéterminé"
          : "Congé prolongé";
    return (
      <StatusBadge
        label={item.workStatusLabel?.trim() ? `${label} · ${item.workStatusLabel.trim()}` : label}
        tone="warning"
      />
    );
  }

  return (
    <main className="tagora-app-shell employes-ressources-page">
      <div className="tagora-app-content ui-stack-lg" style={{ maxWidth: 1280 }}>
        <HororaActionConfirm
          request={pendingConfirm}
          busy={confirmBusy}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={() => {
            const request = pendingConfirm;
            const run = request?.run;
            if (!run || confirmBusy) return;
            setConfirmBusy(true);
            void run().finally(() => {
              setConfirmBusy(false);
              setPendingConfirm((current) => (current === request ? null : current));
            });
          }}
        />
        <HeaderTagora
          title="Employés"
          subtitle="La fiche, l'entreprise, l'état d'accès et la prochaine action. L'identité de connexion reste dans Nexus."
          actions={
            <div className="tagora-actions">
              <Link href="/direction/ressources/employes/nouveau" className="tagora-dark-action">
                Nouvel employé
              </Link>
            </div>
          }
        />

        <section className="tagora-panel-muted employes-account-crosslinks" aria-label="Liens gestion des accès">
          <div className="employes-account-crosslinks-inner">
            <p className="tagora-note employes-account-crosslinks-label" style={{ margin: 0 }}>
              Accès portail et demandes de comptes
            </p>
            <div className="employes-account-crosslinks-actions">
              <Link href="/direction/demandes-comptes" className="tagora-dark-outline-action employes-action-btn">
                Demandes de comptes · Gestion des accès
              </Link>
              <Link
                href="/direction/demandes-comptes?create=1"
                className="tagora-dark-action employes-action-btn"
              >
                Créer un accès
              </Link>
            </div>
          </div>
        </section>

        <FeedbackMessage message={message} type={messageType} />

        <section className="tagora-panel ui-stack-md">
          <div className="employes-ressources-toolbar">
            <h2 className="employes-ressources-panel-title">Liste des employés</h2>
            <button
              type="button"
              className="tagora-dark-outline-action"
              onClick={() => void fetchEmployes()}
              disabled={loading}
            >
              {loading ? "Actualisation…" : "Actualiser"}
            </button>
          </div>

          <div className="employes-ressources-filters">
            <label className="tagora-field" style={{ marginBottom: 0, minWidth: 160 }}>
              <span className="tagora-label">Statut</span>
              <select
                className="tagora-input"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              >
                <option value="active">Actifs</option>
                <option value="inactive">Désactivés / archivés</option>
                <option value="all">Tous</option>
              </select>
            </label>
            <label className="tagora-field" style={{ marginBottom: 0, flex: "1 1 220px", maxWidth: 360 }}>
              <span className="tagora-label">Recherche</span>
              <input
                className="tagora-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nom ou courriel"
              />
            </label>
          </div>

          {loading ? (
            <div className="tagora-panel-muted">
              <p className="tagora-note" style={{ margin: 0 }}>
                Chargement…
              </p>
            </div>
          ) : loadFailed ? (
            <div className="tagora-panel-muted">
              <p className="tagora-note" style={{ margin: 0 }}>
                La liste n&apos;a pas pu être chargée. Un tableau vide ne signifie pas qu&apos;il n&apos;y a aucun employé.
              </p>
            </div>
          ) : displayedEmployes.length === 0 ? (
            <div className="tagora-panel-muted">
              <p className="tagora-note" style={{ margin: 0 }}>
                Aucun employé ne correspond à ce filtre.
              </p>
            </div>
          ) : (
            <DataTable
              columns={[
                { key: "nom", label: "Employé" },
                { key: "compagnie", label: "Entreprise" },
                { key: "fonction", label: "Fonction" },
                { key: "courriel", label: "Compte lié" },
                { key: "statut", label: "Accès" },
                { key: "actions", label: "Prochaine action" },
              ]}
            >
              {displayedEmployes.map((item) => (
                <DataTableRow key={item.id}>
                  <DataTableCell>{item.nom || "—"}</DataTableCell>
                  <DataTableCell>
                    {item.primary_company ? getCompanyLabel(item.primary_company) : "—"}
                  </DataTableCell>
                  <DataTableCell>
                    {formatFonctionsLabels(item.fonctions ?? null, item.fonction_autre ?? null)}
                  </DataTableCell>
                  <DataTableCell>{item.courriel || "Aucun compte lié"}</DataTableCell>
                  <DataTableCell>
                    <div className="employes-statut-stack">
                      <StatusBadge
                        label={isActiveRow(item) ? "Actif" : "Désactivé / archivé"}
                        tone={isActiveRow(item) ? "success" : "default"}
                      />
                      {workStatusBadge(item)}
                    </div>
                  </DataTableCell>
                  <DataTableCell>
                    <div className="employes-actions-stack">
                      <Link
                        href={`/direction/ressources/employes/${item.id}`}
                        className="tagora-dark-outline-action employes-action-btn"
                      >
                        Ouvrir la fiche
                      </Link>
                      {isActiveRow(item) ? (
                        <button
                          type="button"
                          className="tagora-btn-danger employes-action-btn"
                          onClick={() => handleDeactivate(item.id)}
                          disabled={actionId === item.id}
                        >
                          {actionId === item.id ? "…" : "Désactiver"}
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="tagora-dark-action employes-action-btn"
                            onClick={() => handleReactivate(item.id)}
                            disabled={actionId === item.id}
                          >
                            {actionId === item.id ? "…" : "Réactiver"}
                          </button>
                          <button
                            type="button"
                            className="tagora-dark-outline-action employes-action-btn"
                            onClick={() => void handleArchiveDelete(item.id)}
                            disabled={actionId === item.id}
                          >
                            {actionId === item.id ? "…" : "Supprimer la fiche"}
                          </button>
                        </>
                      )}
                    </div>
                  </DataTableCell>
                </DataTableRow>
              ))}
            </DataTable>
          )}
        </section>
      </div>
    </main>
  );
}
