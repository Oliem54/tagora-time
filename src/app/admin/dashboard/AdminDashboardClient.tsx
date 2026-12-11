"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BriefcaseBusiness,
  CalendarDays,
  ClipboardList,
  Clock3,
  FileStack,
  Files,
  ReceiptText,
  Target,
  TimerReset,
  Wallet,
  Truck,
  Package,
  UsersRound,
  UserCog,
  Bell,
  Waypoints,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { supabase } from "@/app/lib/supabase/client";
import { useCurrentAccess } from "@/app/hooks/useCurrentAccess";
import { signOutToSwitchAccount } from "@/app/lib/auth/password-mfa.client";
import HororaAppShell from "@/app/components/horora/HororaAppShell";
import SecondaryButton from "@/app/components/ui/SecondaryButton";
import TagoraLoadingScreen from "@/app/components/ui/TagoraLoadingScreen";
import TagoraCountBadge from "@/app/components/TagoraCountBadge";
import type { TagoraStatTone } from "@/app/components/tagora-stat-tone";

type ModuleGroupId = "supervision" | "operations" | "administration" | "finance";

type ModuleDefinition = {
  id: string;
  href: string;
  label: string;
  description: string;
  group: ModuleGroupId;
  icon: LucideIcon;
  tone: TagoraStatTone;
  /** compteur badges (admin uniquement) */
  pendingKey?: "effectifs_schedule" | "alert_center";
};

const ALERT_CENTER_HREF = "/direction/alertes";

const MODULE_GROUPS: { id: ModuleGroupId; title: string; subtitle: string }[] = [
  {
    id: "supervision",
    title: "Supervision",
    subtitle: "Suivi centralise des alertes et files d'attente.",
  },
  {
    id: "operations",
    title: "Operations et suivi",
    subtitle: "Livraisons, terrain et documents.",
  },
  {
    id: "administration",
    title: "Administration",
    subtitle: "Comptes, horodateur, effectifs et controles.",
  },
  {
    id: "finance",
    title: "Finance & remuneration",
    subtitle: "Paie, refacturation intercompagnies et donnees financieres reservees a l administration.",
  },
];

const MODULES: ModuleDefinition[] = [
  {
    id: "alert-center",
    href: ALERT_CENTER_HREF,
    label: "Centre d'alertes",
    description: "Alertes direction, SMS, courriels et suivis a traiter.",
    group: "supervision",
    icon: Bell,
    tone: "orange",
    pendingKey: "alert_center",
  },
  {
    id: "livraisons",
    href: "/direction/livraisons",
    label: "Livraisons",
    description: "Planification et suivi des livraisons.",
    group: "operations",
    icon: Truck,
    tone: "blue",
  },
  {
    id: "ramassages",
    href: "/direction/ramassages",
    label: "Ramassages",
    description: "Planification et suivi des ramassages clients.",
    group: "operations",
    icon: Package,
    tone: "blue",
  },
  {
    id: "terrain",
    href: "/direction/terrain",
    label: "Terrain",
    description: "Carte en direct et equipes.",
    group: "operations",
    icon: Waypoints,
    tone: "cyan",
  },
  {
    id: "documents",
    href: "/direction/documents",
    label: "Documents",
    description: "Dossiers et pieces.",
    group: "operations",
    icon: Files,
    tone: "blue",
  },
  {
    id: "comptes",
    href: "/direction/demandes-comptes",
    label: "Gestion des comptes employes",
    description: "Acces et fiches employes.",
    group: "administration",
    icon: UsersRound,
    tone: "purple",
  },
  {
    id: "utilisateurs",
    href: "/admin/utilisateurs",
    label: "Utilisateurs et permissions",
    description: "Annuaire préparé. Un rôle Nexus n'ouvre ni la finance ni la paie.",
    group: "administration",
    icon: UserCog,
    tone: "purple",
  },
  {
    id: "horodateur",
    href: "/direction/horodateur",
    label: "Horodateur",
    description: "Quarts, pointage et anomalies.",
    group: "administration",
    icon: Clock3,
    tone: "green",
  },
  {
    id: "horodateur-registre",
    href: "/direction/horodateur/registre",
    label: "Registre des heures",
    description: "Historique des heures et punchs par periode.",
    group: "administration",
    icon: ClipboardList,
    tone: "cyan",
  },
  {
    id: "horodateur-quarts",
    href: "/direction/horodateur/quarts",
    label: "Quarts passés",
    description: "Consultation des quarts antérieurs (lecture seule).",
    group: "administration",
    icon: TimerReset,
    tone: "cyan",
  },
  {
    id: "effectifs",
    href: "/direction/effectifs",
    label: "Calendrier des effectifs",
    description: "Couverture des équipes par département.",
    group: "administration",
    icon: CalendarDays,
    tone: "cyan",
    pendingKey: "effectifs_schedule",
  },
  {
    id: "remuneration",
    href: "/admin/remuneration",
    label: "Finance & remuneration",
    description: "Hub paie, taux et donnees financieres reservees a l administration.",
    group: "finance",
    icon: Wallet,
    tone: "purple",
  },
  {
    id: "paie",
    href: "/admin/paie",
    label: "Paie (synthese)",
    description: "Synthese payroll par compagnie.",
    group: "finance",
    icon: ReceiptText,
    tone: "purple",
  },
  {
    id: "paie-compagnies",
    href: "/admin/paie-compagnies",
    label: "Repartition Oliem / Titan",
    description: "Detail des heures par compagnie et ventilation Oliem / Titan.",
    group: "finance",
    icon: ReceiptText,
    tone: "purple",
  },
  {
    id: "temps-titan-finance",
    href: "/admin/temps-titan-finance",
    label: "Journal des heures et couts",
    description: "Heures, couts salariaux et refacturation intercompagnies.",
    group: "finance",
    icon: TimerReset,
    tone: "orange",
  },
  {
    id: "facturation",
    href: "/admin/facturation-titan",
    label: "Refacturation intercompagnies",
    description: "Montants a refacturer entre Oliem et Titan.",
    group: "finance",
    icon: FileStack,
    tone: "orange",
  },
  {
    id: "commissions",
    href: "/admin/commissions",
    label: "Commissions & objectifs",
    description: "Objectifs de vente, regles, validation et paiement des commissions.",
    group: "finance",
    icon: Target,
    tone: "green",
  },
  {
    id: "ressources",
    href: "/direction/ressources",
    label: "Ressources",
    description: "Employes, flotte et referentiels.",
    group: "administration",
    icon: BriefcaseBusiness,
    tone: "purple",
  },
];

export default function AdminDashboardClient() {
  const router = useRouter();
  const { user, loading } = useCurrentAccess();
  const [effectifsSchedulePending, setEffectifsSchedulePending] = useState<number | null>(null);
  const [alertCenterMeta, setAlertCenterMeta] = useState({
    badgeTotal: 0,
    failed: 0,
    critical: 0,
  });
  const [alertOpenSum, setAlertOpenSum] = useState(0);

  useEffect(() => {
    if (loading || !user) {
      return;
    }
    let cancelled = false;
    const ac = new AbortController();
    (async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.access_token || cancelled) {
          return;
        }
        const token = session.access_token;
        const summaryRes = await fetch("/api/direction/alert-center/summary", {
          headers: { Authorization: `Bearer ${token}` },
          signal: ac.signal,
        });

        if (cancelled) return;

        if (!summaryRes.ok) {
          setEffectifsSchedulePending(null);
          setAlertCenterMeta({ badgeTotal: 0, failed: 0, critical: 0 });
          setAlertOpenSum(0);
          return;
        }

        const s = (await summaryRes.json()) as {
          open?: {
            effectifsScheduleRequests?: unknown;
            sum?: unknown;
          };
          failed?: { total?: unknown; smsOrEmail?: unknown };
          criticalUntreated?: { total?: unknown };
          badgeTotal?: unknown;
        };

        const ef = Number(s.open?.effectifsScheduleRequests);
        setEffectifsSchedulePending(Number.isFinite(ef) ? Math.max(0, ef) : null);
        const bt = Number(s.badgeTotal);
        const fl = Number(s.failed?.smsOrEmail ?? s.failed?.total);
        const cr = Number(s.criticalUntreated?.total);
        setAlertCenterMeta({
          badgeTotal: Number.isFinite(bt) ? Math.max(0, bt) : 0,
          failed: Number.isFinite(fl) ? Math.max(0, fl) : 0,
          critical: Number.isFinite(cr) ? Math.max(0, cr) : 0,
        });
        const os = Number(s.open?.sum);
        setAlertOpenSum(Number.isFinite(os) ? Math.max(0, os) : 0);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") {
          return;
        }
        if (!cancelled) {
          setEffectifsSchedulePending(null);
          setAlertCenterMeta({ badgeTotal: 0, failed: 0, critical: 0 });
          setAlertOpenSum(0);
        }
      }
    })();
    return () => {
      cancelled = true;
      ac.abort();
    };
  }, [loading, user]);

  useEffect(() => {
    if (loading || user) {
      return;
    }
    router.replace("/direction/login");
  }, [loading, user, router]);

  const groupedModules = useMemo(
    () =>
      MODULE_GROUPS.map((group) => ({
        ...group,
        modules: MODULES.filter((m) => m.group === group.id),
      })).filter((g) => g.modules.length > 0),
    []
  );

  async function handleLogout() {
    const loginPath = await signOutToSwitchAccount();
    router.push(loginPath);
  }

  function badgeForModule(m: ModuleDefinition) {
    if (
      m.pendingKey === "alert_center" &&
      alertCenterMeta.badgeTotal > 0
    ) {
      const n = alertCenterMeta.badgeTotal;
      return (
        <TagoraCountBadge aria-label={`${n} alerte(s) au centre d'alertes`}>
          {n > 99 ? "99+" : n}
        </TagoraCountBadge>
      );
    }
    if (
      m.pendingKey === "effectifs_schedule" &&
      effectifsSchedulePending != null &&
      effectifsSchedulePending > 0
    ) {
      const n = effectifsSchedulePending;
      return (
        <TagoraCountBadge aria-label={`${n} demande${n > 1 ? "s" : ""} d'horaire en attente`}>
          {n > 99 ? "99+" : n}
        </TagoraCountBadge>
      );
    }
    return null;
  }

  if (loading) {
    return (
      <TagoraLoadingScreen
        isLoading
        message="Chargement de votre espace..."
        fullScreen
      />
    );
  }

  if (!user) {
    return null;
  }

  return (
    <HororaAppShell
      workspace="admin"
      active="dashboard"
      title="Aujourd'hui"
      subtitle="Décisions du jour, puis les raccourcis Admin."
      primaryAction={
        <SecondaryButton onClick={handleLogout}>Se déconnecter</SecondaryButton>
      }
    >
      <div className="horora-today">
        <section className="horora-today-hero">
          <p className="horora-today-kicker">Aujourd&apos;hui</p>
          <h2>Ce qui demande une décision</h2>
          <p>
            Quatre indicateurs, puis les raccourcis du rôle Admin. Le reste des fonctions est dans le menu, au même endroit à chaque visite.
          </p>
        </section>

        <section className="horora-today-metrics" aria-label="Indicateurs du jour">
          <article>
            <span>À traiter</span>
            <strong>{alertOpenSum}</strong>
          </article>
          <article>
            <span>Critiques</span>
            <strong>{alertCenterMeta.critical}</strong>
          </article>
          <article>
            <span>Échecs SMS ou courriel</span>
            <strong>{alertCenterMeta.failed}</strong>
          </article>
          <article>
            <span>Horaires en attente</span>
            <strong>{effectifsSchedulePending ?? "—"}</strong>
          </article>
        </section>

        <section className="horora-today-shortcuts" aria-label="Raccourcis">
          <a href="/admin/commissions">Commissions et objectifs</a>
          <a href="/employe/horodateur">Mon horodateur</a>
          <a href="/direction/horodateur">Gestion des pointages</a>
          <a href="/admin/utilisateurs">Utilisateurs</a>
          <button type="button" onClick={() => router.push(`${ALERT_CENTER_HREF}?status=open`)}>
            Centre d&apos;alertes
          </button>
        </section>

        {groupedModules.map((group) => (
          <section key={group.id} className="horora-today-directory">
            <header>
              <h2>{group.title}</h2>
              <p>{group.subtitle}</p>
            </header>
            <ul>
              {group.modules.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() =>
                      router.push(
                        item.id === "alert-center"
                          ? `${ALERT_CENTER_HREF}?status=open`
                          : item.href
                      )
                    }
                  >
                    <span>{item.label}</span>
                    <small>{item.description}</small>
                  </button>
                  {badgeForModule(item)}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </HororaAppShell>
  );
}
