"use client";

import { useEffect, useMemo, useState } from "react";

import { hororaNexusSessionRequestInit } from "@/app/lib/auth/horora-nexus-session.client";
import {
  NOTIFICATION_ALERT_CATEGORIES,
  NOTIFICATION_CHANNELS,
  coverageSummary,
  defaultNotificationCenterConfig,
  estimateSmsSegments,
  notificationCategoryLabel,
  previewRecipients,
  renderSmsTemplate,
  resolveEffectiveAlert,
  simulateNotificationScenario,
  smsDeliveryStatusLabel,
  validateDeclaredClockTime,
  type NotificationAlertCategory,
  type NotificationCenterConfig,
  type NotificationChannel,
  type NotificationEmployeeRef,
} from "@/app/lib/horodateur-premium-2027/notification-policy.shared";
import {
  centerLoadFeedback,
  centerSaveConfirmation,
  centerTransportError,
} from "@/app/lib/horodateur-premium-2027/notification-feedback.shared";

type HistoryRow = {
  id: string;
  employeeName: string;
  eventType: string;
  recipient?: string;
  channel: string;
  scheduledAt: string | null;
  triggeredAt: string | null;
  status: string;
  response?: string | null;
  exceptionId?: string | null;
  linkedEventId?: string | null;
  providerSid: string | null;
  deliveryStatus: string | null;
};

type AuditRow = { id: string; created_at: string };

type LoadPayload = {
  config: NotificationCenterConfig;
  persisted: boolean;
  employees: NotificationEmployeeRef[];
  history: HistoryRow[];
  audit: AuditRow[];
  summary: { text: string };
  error?: string;
};

const STATUS_LABEL: Record<string, string> = {
  not_generated: smsDeliveryStatusLabel("not_generated"),
  skipped: smsDeliveryStatusLabel("skipped"),
  queued: smsDeliveryStatusLabel("queued"),
  accepted: smsDeliveryStatusLabel("accepted"),
  sent: smsDeliveryStatusLabel("sent"),
  delivered: smsDeliveryStatusLabel("delivered"),
  failed: smsDeliveryStatusLabel("failed"),
};

const PUNCH_CATEGORIES = [
  "missing_entry",
  "missing_exit",
  "missing_break_start",
  "missing_break_end",
  "missing_meal_start",
  "missing_meal_end",
] as const;

type SimulatorScenario =
  | "no_response"
  | "late_response"
  | "still_working"
  | "punch_between"
  | "past_declaration";

function scenarioTiming(scenario: SimulatorScenario): {
  responseAtMinute: number | null;
  punchAtMinute: number | null;
} {
  switch (scenario) {
    case "late_response":
      return { responseAtMinute: 20, punchAtMinute: null };
    case "still_working":
      return { responseAtMinute: 8, punchAtMinute: null };
    case "punch_between":
      return { responseAtMinute: null, punchAtMinute: 12 };
    case "past_declaration":
      return { responseAtMinute: 6, punchAtMinute: null };
    default:
      return { responseAtMinute: null, punchAtMinute: null };
  }
}

function minutesToClock(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

const CHANNEL_LABEL: Record<NotificationChannel, string> = {
  sms_immediate: "SMS immédiat",
  horora: "Notification HORORA",
  digest: "Résumé regroupé",
  none: "Aucun SMS",
};

export default function NotificationCenterClient() {
  const [section, setSection] = useState<"rules" | "employees" | "recipients" | "history">("rules");
  const [config, setConfig] = useState<NotificationCenterConfig | null>(null);
  const [employees, setEmployees] = useState<NotificationEmployeeRef[]>([]);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [persisted, setPersisted] = useState(false);
  const [message, setMessage] = useState("Chargement…");
  const [query, setQuery] = useState("");
  const [team, setTeam] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [focusId, setFocusId] = useState<number | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  const [scenarioTime, setScenarioTime] = useState("15:30");
  const [scenario, setScenario] = useState<SimulatorScenario>("no_response");
  const [declaredTime, setDeclaredTime] = useState("07:45");
  const [previewCategory, setPreviewCategory] = useState<NotificationAlertCategory>("missing_exit");

  useEffect(() => {
    void refresh();
  }, []);

  async function refresh(keepMessage?: string) {
    try {
      const response = await fetch(
        "/api/direction/notifications-sms",
        hororaNexusSessionRequestInit()
      );
      const body = (await response.json().catch(() => null)) as LoadPayload | null;
      const feedback = centerLoadFeedback({
        ok: response.ok,
        configPresent: Boolean(body?.config),
        persisted: Boolean(body?.persisted),
        error: body?.error ?? null,
        keepMessage,
      });
      if (feedback.phase === "error" || !body?.config) {
        setMessage(feedback.message);
        return;
      }
      setConfig(body.config);
      setEmployees(body.employees);
      setHistory(body.history);
      setAudit(body.audit);
      setPersisted(body.persisted);
      setSelected(
        body.config.coverage.mode === "selected" ? body.config.coverage.employeeIds : []
      );
      setFocusId(body.employees[0]?.employeeId ?? null);
      setMessage(feedback.message);
    } catch {
      setMessage(centerTransportError().message);
    }
  }

  const activeEmployees = employees.filter((person) => person.active);
  const teams = Array.from(new Set(activeEmployees.map((person) => person.team).filter(Boolean))) as string[];
  const visible = activeEmployees.filter((person) => {
    const matchesName = person.fullName.toLowerCase().includes(query.trim().toLowerCase());
    const matchesTeam = !team || person.team === team;
    return matchesName && matchesTeam;
  });
  const summary = config
    ? coverageSummary({ config, employees: activeEmployees })
    : { text: "", covered: 0, activeSmsCategories: 0, recipients: 0 };
  const focus = activeEmployees.find((person) => person.employeeId === focusId) ?? null;
  const preview = config && focus
    ? previewRecipients({ config, employee: focus, category: previewCategory })
    : null;
  const timing = scenarioTiming(scenario);
  const declaredClock = validateDeclaredClockTime(declaredTime);
  const simulation = config && focus
    ? simulateNotificationScenario({
        config,
        employee: focus,
        category: previewCategory,
        scheduledLabel: scenarioTime,
        forgotten: true,
        responseAtMinute: timing.responseAtMinute,
        punchAtMinute: timing.punchAtMinute,
      })
    : null;

  const templatePreview = useMemo(() => {
    if (!config) return null;
    const rendered = renderSmsTemplate(config.templates.fr.missing_exit ?? "", {
      nom: focus?.fullName ?? "Employé",
      heure: scenarioTime,
      evenement: "Sortie manquante",
      lien: "[lien]",
    });
    return { ...rendered, estimate: estimateSmsSegments(rendered.body) };
  }, [config, focus, scenarioTime]);

  function patchCategory(
    category: NotificationAlertCategory,
    patch: Partial<NotificationCenterConfig["categories"][NotificationAlertCategory]>
  ) {
    setConfig((current) => {
      if (!current) return current;
      return {
        ...current,
        categories: {
          ...current.categories,
          [category]: { ...current.categories[category], ...patch },
        },
      };
    });
  }

  async function save() {
    if (!config || saving) return;
    const confirmation = centerSaveConfirmation();
    setSaving(true);
    setMessage("Enregistrement…");
    try {
      const response = await fetch(
        "/api/direction/notifications-sms",
        hororaNexusSessionRequestInit({
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ config }),
        })
      );
      const body = (await response.json().catch(() => null)) as { error?: string; config?: NotificationCenterConfig } | null;
      if (!response.ok || !body?.config) {
        setMessage(body?.error ?? "Enregistrement impossible.");
        return;
      }
      setConfig(body.config);
      setPersisted(true);
      setMessage(confirmation);
      await refresh(confirmation);
    } catch {
      setMessage(centerTransportError().message);
    } finally {
      setSaving(false);
    }
  }

  async function restore(auditId: string) {
    const response = await fetch(
      "/api/direction/notifications-sms",
      hororaNexusSessionRequestInit({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", auditId }),
      })
    );
    if (!response.ok) {
      setMessage("La version précédente n'a pas été restaurée.");
      return;
    }
    await refresh();
  }

  function coverSelection() {
    setConfig((current) =>
      current
        ? {
            ...current,
            coverage: {
              ...current.coverage,
              mode: "selected",
              employeeIds: selected,
            },
          }
        : current
    );
  }

  function resetFocusToTeam() {
    if (!focus || !config) return;
    setConfig({
      ...config,
      overrides: config.overrides.filter((item) => item.employeeId !== focus.employeeId),
    });
  }

  if (!config) {
    const failed = message !== "Chargement…";
    return (
      <p role="status">
        {message}
        {failed ? (
          <>
            {" "}
            <button type="button" onClick={() => void refresh()}>
              Réessayer
            </button>
          </>
        ) : null}
      </p>
    );
  }

  return (
    <div className="notification-center">
      <p className="notification-summary">{summary.text}</p>
      <p className="notification-note" role="status">{message}{persisted ? "" : " Rien n'est envoyé pendant la préparation."}</p>
      <div className="notification-tabs">
        {(
          [
            ["rules", "Règles d'alertes"],
            ["employees", "Employés concernés"],
            ["recipients", "Responsables"],
            ["history", "Historique"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" className={section === id ? "is-active" : ""} onClick={() => setSection(id)}>
            {label}
          </button>
        ))}
      </div>

      {section === "rules" && (
        <section>
          {NOTIFICATION_ALERT_CATEGORIES.map((category) => {
            const rule = config.categories[category];
            return (
              <article key={category} className="notification-rule">
                <label>
                  <input
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={(event) => patchCategory(category, { enabled: event.target.checked })}
                  />
                  {notificationCategoryLabel(category)}
                </label>
                <select
                  value={rule.employeeChannel}
                  onChange={(event) =>
                    patchCategory(category, { employeeChannel: event.target.value as NotificationChannel })
                  }
                >
                  {NOTIFICATION_CHANNELS.map((channel) => (
                    <option key={channel} value={channel}>Employé : {CHANNEL_LABEL[channel]}</option>
                  ))}
                </select>
                <select
                  value={rule.directionChannel}
                  onChange={(event) =>
                    patchCategory(category, { directionChannel: event.target.value as NotificationChannel })
                  }
                >
                  {NOTIFICATION_CHANNELS.map((channel) => (
                    <option key={channel} value={channel}>Direction : {CHANNEL_LABEL[channel]}</option>
                  ))}
                </select>
              </article>
            );
          })}
          <button type="button" onClick={() => setAdvanced((value) => !value)}>
            {advanced ? "Masquer les réglages avancés" : "Réglages avancés"}
          </button>
          {advanced && (
            <div className="notification-advanced">
              <label>
                Délai de rappel (minutes)
                <input
                  type="number"
                  min={5}
                  value={config.reminderDelayMinutes}
                  onChange={(event) =>
                    setConfig({ ...config, reminderDelayMinutes: Math.max(5, Number(event.target.value) || 5) })
                  }
                />
              </label>
              <label>
                Limite SMS employé / jour
                <input
                  type="number"
                  min={1}
                  value={config.employeeDailySmsLimit}
                  onChange={(event) =>
                    setConfig({ ...config, employeeDailySmsLimit: Math.max(1, Number(event.target.value) || 1) })
                  }
                />
              </label>
              <label>
                Limite SMS direction / jour
                <input
                  type="number"
                  min={1}
                  value={config.directionDailySmsLimit}
                  onChange={(event) =>
                    setConfig({ ...config, directionDailySmsLimit: Math.max(1, Number(event.target.value) || 1) })
                  }
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={config.quietHours.enabled}
                  onChange={(event) =>
                    setConfig({
                      ...config,
                      quietHours: { ...config.quietHours, enabled: event.target.checked },
                    })
                  }
                />
                Heures de tranquillité
              </label>
              <label>
                Début
                <input
                  type="time"
                  value={minutesToClock(config.quietHours.startMinutes)}
                  onChange={(event) => {
                    const parsed = validateDeclaredClockTime(event.target.value);
                    if (!parsed.ok) return;
                    const [hour, minute] = parsed.time.split(":").map(Number);
                    setConfig({
                      ...config,
                      quietHours: { ...config.quietHours, startMinutes: hour * 60 + minute },
                    });
                  }}
                />
              </label>
              <label>
                Fin
                <input
                  type="time"
                  value={minutesToClock(config.quietHours.endMinutes)}
                  onChange={(event) => {
                    const parsed = validateDeclaredClockTime(event.target.value);
                    if (!parsed.ok) return;
                    const [hour, minute] = parsed.time.split(":").map(Number);
                    setConfig({
                      ...config,
                      quietHours: { ...config.quietHours, endMinutes: hour * 60 + minute },
                    });
                  }}
                />
              </label>
              <p>Aucun SMS pendant cette plage. L'anomalie reste visible dans HORORA.</p>
              <label>
                Message de sortie manquante
                <textarea
                  value={config.templates.fr.missing_exit ?? ""}
                  onChange={(event) =>
                    setConfig({
                      ...config,
                      templates: {
                        ...config.templates,
                        fr: { ...config.templates.fr, missing_exit: event.target.value },
                      },
                    })
                  }
                />
              </label>
              {templatePreview && !templatePreview.rejected && (
                <p>
                  Aperçu : {templatePreview.body} — {templatePreview.estimate.segments} segment(s). Aucun envoi.
                </p>
              )}
              {templatePreview?.rejected && <p>Ce modèle contient une variable non autorisée.</p>}
            </div>
          )}
        </section>
      )}

      {section === "employees" && (
        <section>
          <div className="notification-toolbar">
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un nom" />
            <select value={team} onChange={(event) => setTeam(event.target.value)}>
              <option value="">Toutes les équipes</option>
              {teams.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
            <button type="button" onClick={() => setSelected(visible.map((person) => person.employeeId))}>
              Sélectionner l'affichage
            </button>
            <button type="button" onClick={() => setSelected([])}>Tout retirer</button>
            <button type="button" onClick={coverSelection}>Appliquer la sélection</button>
            <p>Une sélection vide ne couvre personne. « Tous les employés actifs » reste un choix séparé.</p>
            <p>L'équipe affichée reprend la fonction de la fiche. Aucun département distinct n'est enregistré.</p>
            <button
              type="button"
              onClick={() =>
                setConfig({
                  ...config,
                  coverage: { ...config.coverage, mode: "all_active", employeeIds: [], excludedEmployeeIds: [] },
                })
              }
            >
              Tous les employés actifs
            </button>
          </div>
          <ul className="notification-people">
            {visible.map((person) => (
              <li key={person.employeeId}>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.includes(person.employeeId)}
                    onChange={(event) =>
                      setSelected((current) =>
                        event.target.checked
                          ? [...current, person.employeeId]
                          : current.filter((id) => id !== person.employeeId)
                      )
                    }
                  />
                  {person.fullName}
                  {person.team ? ` · ${person.team}` : ""}
                  {person.hasFixedEnd ? "" : " · sans heure fixe"}
                </label>
                <button type="button" onClick={() => setFocusId(person.employeeId)}>Voir la règle</button>
              </li>
            ))}
          </ul>
          {focus && (
            <article className="notification-focus">
              <h2>{focus.fullName}</h2>
              <ul>
                {(["missing_entry", "missing_exit", "missing_meal_start", "missing_break_start"] as const).map((category) => {
                  const effective = resolveEffectiveAlert({ config, employee: focus, category });
                  return (
                    <li key={category}>
                      {notificationCategoryLabel(category)} : {effective.employeeSms ? "activé" : "désactivé"}
                      {" · "}source {effective.source}
                    </li>
                  );
                })}
              </ul>
              <p>Responsable affiché dans l'aperçu de sortie. Recevoir un SMS n'accorde pas de droit d'approbation.</p>
              <button type="button" onClick={resetFocusToTeam}>Réinitialiser aux paramètres de l'équipe</button>
            </article>
          )}
        </section>
      )}

      {section === "recipients" && (
        <section>
          <p>Choisissez nommément qui reçoit une alerte. Les autres gestionnaires n'en reçoivent pas.</p>
          {config.recipients.map((recipient) => (
            <article key={recipient.id} className="notification-rule">
              <strong>{recipient.name}</strong>
              <select
                value={recipient.channel}
                onChange={(event) =>
                  setConfig({
                    ...config,
                    recipients: config.recipients.map((item) =>
                      item.id === recipient.id
                        ? { ...item, channel: event.target.value as NotificationChannel }
                        : item
                    ),
                  })
                }
              >
                {NOTIFICATION_CHANNELS.map((channel) => (
                  <option key={channel} value={channel}>{CHANNEL_LABEL[channel]}</option>
                ))}
              </select>
              <label>
                Remplaçant
                <select
                  value={recipient.backupRecipientId ?? ""}
                  onChange={(event) =>
                    setConfig({
                      ...config,
                      recipients: config.recipients.map((item) =>
                        item.id === recipient.id
                          ? { ...item, backupRecipientId: event.target.value || null }
                          : item
                      ),
                    })
                  }
                >
                  <option value="">Aucun</option>
                  {config.recipients
                    .filter((item) => item.id !== recipient.id)
                    .map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                </select>
              </label>
              <label>
                Équipe suivie
                <select
                  value={recipient.teams[0] ?? ""}
                  onChange={(event) =>
                    setConfig({
                      ...config,
                      recipients: config.recipients.map((item) =>
                        item.id === recipient.id
                          ? { ...item, teams: event.target.value ? [event.target.value] : [] }
                          : item
                      ),
                    })
                  }
                >
                  <option value="">Toutes les équipes</option>
                  {teams.map((item) => (
                    <option key={item} value={item}>{item}</option>
                  ))}
                </select>
              </label>
              {PUNCH_CATEGORIES.map((category) => (
                <label key={category}>
                  <input
                    type="checkbox"
                    checked={recipient.categories.includes(category)}
                    onChange={(event) =>
                      setConfig({
                        ...config,
                        recipients: config.recipients.map((item) => {
                          if (item.id !== recipient.id) return item;
                          const categories = event.target.checked
                            ? [...item.categories, category]
                            : item.categories.filter((value) => value !== category);
                          return { ...item, categories };
                        }),
                      })
                    }
                  />
                  {notificationCategoryLabel(category)}
                </label>
              ))}
              <button
                type="button"
                onClick={() =>
                  setConfig({
                    ...config,
                    recipients: config.recipients.filter((item) => item.id !== recipient.id),
                  })
                }
              >
                Retirer
              </button>
            </article>
          ))}
          <label>
            Ajouter un responsable
            <select
              defaultValue=""
              onChange={(event) => {
                const person = activeEmployees.find((item) => String(item.employeeId) === event.target.value);
                if (!person) return;
                setConfig({
                  ...config,
                  recipients: [
                    ...config.recipients,
                    {
                      id: `employee-${person.employeeId}`,
                      name: person.fullName,
                      organizationId: config.organizationId,
                      employeeId: person.employeeId,
                      categories: ["missing_entry", "missing_exit"],
                      channel: "sms_immediate",
                      employeeIds: focus ? [focus.employeeId] : [],
                      teams: [],
                      departments: [],
                      backupRecipientId: null,
                      canApprove: false,
                    },
                  ],
                });
                event.target.value = "";
              }}
            >
              <option value="">Choisir</option>
              {activeEmployees.map((person) => (
                <option key={person.employeeId} value={person.employeeId}>{person.fullName}</option>
              ))}
            </select>
          </label>
          {preview && (
            <article className="notification-focus">
              <h2>Qui recevra cette alerte ?</h2>
              <label>
                Événement simulé
                <select
                  value={previewCategory}
                  onChange={(event) => setPreviewCategory(event.target.value as NotificationAlertCategory)}
                >
                  {PUNCH_CATEGORIES.map((category) => (
                    <option key={category} value={category}>{notificationCategoryLabel(category)}</option>
                  ))}
                </select>
              </label>
              <p>
                Événement : {notificationCategoryLabel(previewCategory)}
                {focus ? ` de ${focus.fullName}` : ""}.
              </p>
              <p>{preview.summary}</p>
              {preview.noDirectionRecipient && (
                <p>Aucun responsable SMS. L'alerte reste dans HORORA, sans routage vers une autre personne.</p>
              )}
              <p>Aperçu seulement. Aucun message n'est envoyé.</p>
            </article>
          )}
        </section>
      )}

      {section === "history" && (
        <section>
          <div className="notification-history">
          <table>
            <thead>
              <tr>
                <th>Employé</th>
                <th>Événement</th>
                <th>Destinataire</th>
                <th>Canal</th>
                <th>Heure prévue</th>
                <th>Déclenchement</th>
                <th>Statut</th>
                <th>Réponse</th>
                <th>Exception</th>
                <th>Référence d'envoi</th>
                <th>Livraison</th>
              </tr>
            </thead>
            <tbody>
              {history.map((row) => (
                <tr key={row.id}>
                  <td>{row.employeeName}</td>
                  <td>{row.eventType}</td>
                  <td>{row.recipient ?? row.employeeName}</td>
                  <td>{row.channel}</td>
                  <td>{row.scheduledAt ?? "—"}</td>
                  <td>{row.triggeredAt ?? "—"}</td>
                  <td>{STATUS_LABEL[row.status] ?? row.status}</td>
                  <td>{row.response ?? "—"}</td>
                  <td>{row.exceptionId ?? "—"}</td>
                  <td>{row.providerSid ?? "Non enregistré"}</td>
                  <td>
                    {row.deliveryStatus === "delivered"
                      ? "Livré"
                      : row.status === "accepted"
                        ? "Livraison non confirmée"
                        : row.status === "failed"
                          ? "Échec"
                          : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          {history.length === 0 && <p>Aucune notification sur les 90 derniers jours.</p>}
          <h2>Tester ma configuration</h2>
          <label>
            Situation
            <select value={scenario} onChange={(event) => setScenario(event.target.value as SimulatorScenario)}>
              <option value="no_response">Aucune réponse</option>
              <option value="late_response">Réponse tardive</option>
              <option value="still_working">L'employé travaille encore</option>
              <option value="punch_between">Pointage réel entre deux rappels</option>
              <option value="past_declaration">Déclaration d'une heure déjà passée</option>
            </select>
          </label>
          <label>
            Heure prévue
            <input value={scenarioTime} onChange={(event) => setScenarioTime(event.target.value)} />
          </label>
          {scenario === "past_declaration" && (
            <label>
              Heure déclarée
              <input value={declaredTime} onChange={(event) => setDeclaredTime(event.target.value)} />
            </label>
          )}
          {scenario === "past_declaration" && (
            <p>
              {declaredClock.ok
                ? `${declaredClock.time} est accepté comme déclaration. Ce n'est pas un pointage.`
                : declaredClock.message}
            </p>
          )}
          {simulation && (
            <ul>
              {simulation.steps.map((step) => (
                <li key={step.atMinuteOffset}>
                  {step.label} ({step.atMinuteOffset} min) — employé {step.employeeSms ? "SMS" : "aucun SMS"}
                  {step.directionSms ? " · direction SMS" : ""}
                  {step.recordAnomaly ? " · anomalie conservée" : ""}
                  {step.stops ? " · rappels arrêtés" : ""}
                </li>
              ))}
            </ul>
          )}
          <p>Simulation locale. Aucun SMS réel et aucun pointage modifié.</p>
          {audit.length > 0 && (
            <div>
              <h2>Versions précédentes</h2>
              {audit.map((row) => (
                <button key={row.id} type="button" onClick={() => void restore(row.id)}>
                  Revenir à la version du {new Date(row.created_at).toLocaleString("fr-CA")}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="notification-save">
        <button type="button" onClick={() => void save()} disabled={saving}>
          {saving ? "Enregistrement…" : "Enregistrer"}
        </button>
        <button
          type="button"
          onClick={() => setConfig(defaultNotificationCenterConfig(config.organizationId, config.reminderDelayMinutes))}
        >
          Revenir au modèle proposé
        </button>
      </div>
      <style>{`
        .notification-center { display: grid; gap: 16px; }
        .notification-summary { font-size: 1.15rem; font-weight: 650; }
        .notification-note, .notification-center p { color: #314255; }
        .notification-tabs, .notification-toolbar, .notification-save { display: flex; flex-wrap: wrap; gap: 8px; }
        .notification-tabs button, .notification-toolbar button, .notification-save button, .notification-people button, .notification-rule button {
          border: 1px solid #c9d4e0; background: #fff; border-radius: 999px; padding: 8px 12px;
        }
        .notification-tabs button.is-active { background: #102033; color: #fff; }
        .notification-rule, .notification-focus, .notification-people li {
          display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
          padding: 12px 0; border-bottom: 1px solid #e6edf4;
        }
        .notification-people { list-style: none; padding: 0; }
        .notification-history { overflow-x: auto; }
        table { width: 100%; border-collapse: collapse; }
        th, td { text-align: left; padding: 8px; border-bottom: 1px solid #e6edf4; font-size: 14px; }
        input, select, textarea { font: inherit; padding: 8px; border-radius: 8px; border: 1px solid #c9d4e0; }
        textarea { width: min(100%, 640px); min-height: 80px; }
        @media (max-width: 720px) {
          .notification-rule, .notification-people li { align-items: stretch; }
          select, input { width: 100%; }
        }
      `}</style>
    </div>
  );
}
