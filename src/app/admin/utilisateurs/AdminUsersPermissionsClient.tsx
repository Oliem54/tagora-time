"use client";

import { useEffect, useState } from "react";
import HororaAppShell from "@/app/components/horora/HororaAppShell";
import {
  hororaNexusSessionRequestInit,
  redirectToNexusLoginIfUnauthenticated,
} from "@/app/lib/auth/horora-nexus-session.client";
import {
  HORORA_DIRECTORY_REFRESH_MS,
  pageDirectoryRows,
  type HororaDirectoryScope,
  type HororaDirectoryUserRow,
  hororaPermissionSectionStatusLabel,
} from "@/app/lib/auth/horora-authorized-module-directory.shared";

type DirectoryResponse = {
  success?: boolean;
  blocker?: string | null;
  serviceMessage?: string;
  serviceStatus?: string;
  scope?: HororaDirectoryScope | null;
  rows?: HororaDirectoryUserRow[];
  error?: string;
};

export default function AdminUsersPermissionsClient() {
  const [rows, setRows] = useState<HororaDirectoryUserRow[]>([]);
  const [blocker, setBlocker] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [scope, setScope] = useState<HororaDirectoryScope | null>(null);
  const [serviceStatus, setServiceStatus] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    let timer = 0;

    async function load() {
      try {
        const res = await fetch(
          "/api/admin/utilisateurs/directory",
          hororaNexusSessionRequestInit({ signal: ac.signal })
        );
        if (redirectToNexusLoginIfUnauthenticated(res.status)) return;
        const json = (await res.json().catch(() => ({}))) as DirectoryResponse;
        if (!res.ok || json.success === false) {
          setError(typeof json.error === "string" ? json.error : "Chargement impossible.");
          return;
        }
        const nextRows = Array.isArray(json.rows) ? json.rows : [];
        setRows(nextRows);
        setScope(json.scope ?? null);
        setServiceStatus(typeof json.serviceStatus === "string" ? json.serviceStatus : null);
        setError(null);
        const message =
          typeof json.serviceMessage === "string"
            ? json.serviceMessage
            : typeof json.blocker === "string"
              ? json.blocker
              : null;
        setBlocker(message);
        setPage((current) => pageDirectoryRows(nextRows, current).page);
        setSelectedKey((current) =>
          current && nextRows.some((row) => row.key === current)
            ? current
            : (nextRows[0]?.key ?? null)
        );
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setError("Chargement impossible.");
      } finally {
        setLoading(false);
      }
    }

    void load();
    timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, HORORA_DIRECTORY_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      ac.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshToken]);

  const paged = pageDirectoryRows(rows, page);
  const selected = rows.find((row) => row.key === selectedKey) ?? null;

  return (
    <HororaAppShell
      workspace="admin"
      active="utilisateurs"
      title="Utilisateurs et permissions"
      subtitle="Les connexions restent dans Nexus. Le pointage personnel est indépendant du rôle et se décide à part."
    >
      <div className="ui-stack-md">
        <p className="tagora-note" style={{ margin: 0, lineHeight: 1.55 }}>
          Les cases ci-dessous n&apos;enregistrent aucune permission. L&apos;autorisation de
          pointage personnel, plus bas, réutilise le registre prévu pour la direction et
          l&apos;administration. Elle ne change pas le rôle. Un refus déjà enregistré le reste
          tant qu&apos;il n&apos;est pas remplacé explicitement.
        </p>

        {blocker ? (
          <div
            className="tagora-panel-muted"
            style={{ padding: 14, borderRadius: 12, lineHeight: 1.5 }}
          >
            {blocker}
          </div>
        ) : null}

        {error ? (
          <p className="tagora-note" style={{ color: "#b91c1c", margin: 0 }}>
            {error}
          </p>
        ) : null}

        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
          <p className="tagora-note" style={{ margin: 0 }}>
            {scope
              ? "Lecture limitée à votre organisation. Les identifiants techniques restent hors de cet écran."
              : "Organisation non résolue. Aucune lecture hors filtre."}
          </p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setRefreshToken((current) => current + 1);
            }}
            style={{ border: "1px solid #cbd5e1", borderRadius: 8, background: "#fff", padding: "6px 10px" }}
          >
            Actualiser
          </button>
        </div>

        {loading ? (
          <p className="tagora-note" style={{ margin: 0 }}>
            Chargement des dossiers employés...
          </p>
        ) : (
          <div className="ui-stack-md">
            <div className="tagora-panel-muted" style={{ padding: 8, borderRadius: 14 }}>
              {rows.length === 0 ? (
                <p className="tagora-note" style={{ margin: 8 }}>
                  Aucun dossier employé local.
                </p>
              ) : (
                paged.rows.map((row) => (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() => setSelectedKey(row.key)}
                    style={{
                      display: "block",
                      width: "100%",
                      textAlign: "left",
                      padding: "10px 12px",
                      borderRadius: 10,
                      border: "none",
                      background: row.key === selectedKey ? "#e2e8f0" : "transparent",
                      cursor: "pointer",
                    }}
                  >
                    <strong>{row.displayName}</strong>
                    <div className="tagora-note" style={{ margin: 0 }}>
                      {row.membershipRole ?? row.nexusRoleKey ?? "Rôle non indiqué"}
                      {" · "}
                      {directoryStatusLabel(row.directoryStatus, serviceStatus, row.identityProjection)}
                    </div>
                  </button>
                ))
              )}
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <button
                type="button"
                disabled={paged.page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Page précédente
              </button>
              <span className="tagora-note">
                Page {paged.page} / {paged.pageCount}
              </span>
              <button
                type="button"
                disabled={paged.page >= paged.pageCount}
                onClick={() => setPage((current) => current + 1)}
              >
                Page suivante
              </button>
            </div>

            {selected ? (
              <>
                <PermissionPreview row={selected} serviceStatus={serviceStatus} />
                <PersonalPunchAuthorization membershipId={selected.membershipId} portalRole={selected.portalRole} />
              </>
            ) : null}
          </div>
        )}
      </div>
    </HororaAppShell>
  );
}

function directoryStatusLabel(
  status: HororaDirectoryUserRow["directoryStatus"],
  serviceStatus: string | null,
  projection: HororaDirectoryUserRow["identityProjection"]
) {
  if (projection === "local_link") {
    return "identité locale liée, annuaire distant non certifié";
  }
  if (projection === "certified_absent") return "absent de l'annuaire certifié";
  if (projection === "remote_denied" && status === "SUSPENDED") return "suspendu dans Nexus";
  if (projection === "remote_denied" && status === "REVOKED") return "révoqué dans Nexus";
  if (status === "ACTIVE") return "autorisé dans Nexus";
  if (status === "PENDING") return "en attente dans Nexus";
  if (status === "SUSPENDED") return "suspendu dans Nexus";
  if (status === "REVOKED") return "révoqué dans Nexus";
  if (serviceStatus === "service_unavailable") return "service Nexus indisponible";
  if (serviceStatus === "ready") return "absent de l'annuaire central";
  return "annuaire central momentanément indisponible";
}

function PersonalPunchAuthorization({
  membershipId,
  portalRole,
}: {
  membershipId: string | null;
  portalRole: HororaDirectoryUserRow["portalRole"];
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [grantStatus, setGrantStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!membershipId) {
      setMessage("Aucune appartenance locale. Le pointage personnel reste bloqué.");
      setGrantStatus(null);
      return;
    }
    const ac = new AbortController();
    void (async () => {
      try {
        const res = await fetch(
          `/api/admin/utilisateurs/pointage-personnel?membershipId=${encodeURIComponent(membershipId)}`,
          hororaNexusSessionRequestInit({ signal: ac.signal })
        );
        if (redirectToNexusLoginIfUnauthenticated(res.status)) return;
        const json = (await res.json().catch(() => ({}))) as {
          message?: string;
          grantStatus?: string | null;
        };
        setMessage(typeof json.message === "string" ? json.message : "Lecture impossible.");
        setGrantStatus(typeof json.grantStatus === "string" ? json.grantStatus : null);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setMessage("Lecture impossible.");
      }
    })();
    return () => ac.abort();
  }, [membershipId]);

  async function submit(action: "grant" | "revoke") {
    if (!membershipId || busy) return;
    setBusy(true);
    try {
      const res = await fetch(
        "/api/admin/utilisateurs/pointage-personnel",
        hororaNexusSessionRequestInit({
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ membershipId, action }),
        })
      );
      if (redirectToNexusLoginIfUnauthenticated(res.status)) return;
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        grantStatus?: string | null;
      };
      setMessage(typeof json.message === "string" ? json.message : "Enregistrement impossible.");
      if (typeof json.grantStatus === "string") setGrantStatus(json.grantStatus);
    } catch {
      setMessage("Enregistrement impossible. Aucune confirmation n'est affichée.");
    } finally {
      setBusy(false);
    }
  }

  const separateGrant = portalRole === "direction" || portalRole === "admin";

  return (
    <section className="tagora-panel" style={{ padding: 16, borderRadius: 14 }}>
      <h2 className="section-title" style={{ marginTop: 0 }}>
        Autoriser le pointage personnel
      </h2>
      <p className="tagora-note" style={{ marginTop: 0, lineHeight: 1.5 }}>
        {portalRole === "employe"
          ? "Ce compte est Employé. Son pointage personnel suit la fiche liée et ne passe pas par une autorisation séparée."
          : "Direction, administration et propriétaire ne reçoivent pas le pointage automatiquement. L'autorisation ci-dessous ne donne aucun droit de gestion."}
      </p>
      {message ? (
        <p className="tagora-note" style={{ marginTop: 0 }} role="status">
          {message}
        </p>
      ) : null}
      {separateGrant && grantStatus !== "table_absent" ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" disabled={busy || !membershipId} onClick={() => void submit("grant")}>
            {busy ? "Enregistrement…" : "Autoriser"}
          </button>
          <button type="button" disabled={busy || !membershipId} onClick={() => void submit("revoke")}>
            Révoquer
          </button>
        </div>
      ) : separateGrant ? (
        <p className="tagora-note" style={{ marginBottom: 0 }}>
          Les boutons restent cachés tant que le registre n&apos;est pas installé. Aucun enregistrement n&apos;est simulé.
        </p>
      ) : null}
    </section>
  );
}

function PermissionPreview({
  row,
  serviceStatus,
}: {
  row: HororaDirectoryUserRow;
  serviceStatus: string | null;
}) {
  return (
    <section className="tagora-panel" style={{ padding: 16, borderRadius: 14 }}>
      <h2 className="section-title" style={{ marginTop: 0 }}>
        {row.displayName}
      </h2>
      <p className="tagora-note" style={{ marginTop: 0 }}>
        Rôle {row.membershipRole ?? row.nexusRoleKey ?? "non indiqué"} ·{" "}
        {directoryStatusLabel(row.directoryStatus, serviceStatus, row.identityProjection)}.
        {row.identityProjection === "local_link"
          ? " Cette liaison n'accorde ni accès Nexus ni permission métier."
          : ""}
        {row.identityProjection === "certified_absent"
          ? " Une absence d'annuaire certifié reste ABSENT et n'est pas une révocation."
          : ""}
        {serviceStatus === "service_unavailable"
          ? " L'indisponibilité du service n'est pas une révocation."
          : ""}
        {row.revocationEnforced ? " La session HORORA est révoquée." : ""}
      </p>
      <div className="ui-stack-xs">
        {row.sections.map((section) => (
          <p key={section.id} className="tagora-note" style={{ margin: 0 }}>
            <strong>{section.label}</strong>
            {section.sensitive ? " · sensible" : ""}
            {" · "}
            {hororaPermissionSectionStatusLabel(section)}
          </p>
        ))}
      </div>
    </section>
  );
}
