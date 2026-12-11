"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BriefcaseBusiness,
  CalendarDays,
  Clock3,
  FileStack,
  Files,
  Route,
  TimerReset,
  Truck,
  Package,
  Target,
  ClipboardList,
  Bell,
  Waypoints,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "../../lib/supabase/client";
import { useCurrentAccess } from "../../hooks/useCurrentAccess";
import { signOutToSwitchAccount } from "@/app/lib/auth/password-mfa.client";
import HororaAppShell from "@/app/components/horora/HororaAppShell";
import SecondaryButton from "@/app/components/ui/SecondaryButton";
import TagoraLoadingScreen from "@/app/components/ui/TagoraLoadingScreen";
import TagoraCountBadge from "@/app/components/TagoraCountBadge";
import type { TagoraStatTone } from "@/app/components/tagora-stat-tone";

type ModulePermission = "documents" | "livraisons" | "terrain" | "ressources" | "commissions" | null;
type ModuleGroupId = "supervision" | "operations" | "gestion";

type ModuleDefinition = {
  href: string;
  label: string;
  description: string;
  permission: ModulePermission;
  group: ModuleGroupId;
  icon: LucideIcon;
  tone: TagoraStatTone;
};

type ModuleGroup = {
  id: ModuleGroupId;
  title: string;
  subtitle: string;
};

const MODULE_GROUPS: ModuleGroup[] = [
  {
    id: "supervision",
    title: "Supervision",
    subtitle: "Suivi centralise des alertes et files d'attente.",
  },
  {
    id: "operations",
    title: "Operations terrain",
    subtitle: "Terrain et suivi.",
  },
  {
    id: "gestion",
    title: "Gestion interne",
    subtitle: "Documents et ressources.",
  },
];

const EFFECTIFS_MODULE_HREF = "/direction/effectifs";
const ALERT_CENTER_HREF = "/direction/alertes";
const EMPLOYEE_REGISTRY_MODULE_HREF = "/direction/comptes-employes";

const MODULES: ModuleDefinition[] = [
  {
    href: ALERT_CENTER_HREF,
    label: "Centre d'alertes",
    description: "Alertes direction, SMS, courriels et suivis a traiter.",
    permission: null,
    group: "supervision",
    icon: Bell,
    tone: "orange",
  },
  {
    href: "/direction/livraisons",
    label: "Livraisons",
    description: "Planification et suivi des livraisons.",
    permission: "livraisons",
    group: "operations",
    icon: Truck,
    tone: "blue",
  },
  {
    href: "/direction/ramassages",
    label: "Ramassages",
    description: "Planification et suivi des ramassages clients.",
    permission: "livraisons",
    group: "operations",
    icon: Package,
    tone: "blue",
  },
  {
    href: "/direction/horodateur",
    label: "Horodateur",
    description: "Qui est en service, en pause ou au dîner, et ce qui attend une validation.",
    permission: null,
    group: "operations",
    icon: Clock3,
    tone: "green",
  },
  {
    href: "/direction/horodateur/registre",
    label: "Registre des heures",
    description: "Historique des quarts, punchs et exceptions.",
    permission: "terrain",
    group: "operations",
    icon: ClipboardList,
    tone: "cyan",
  },
  {
    href: EFFECTIFS_MODULE_HREF,
    label: "Calendrier des effectifs",
    description: "Couverture des équipes par département.",
    permission: null,
    group: "operations",
    icon: CalendarDays,
    tone: "cyan",
  },
  {
    href: "/direction/terrain",
    label: "Terrain",
    description: "Carte en direct et equipes.",
    permission: "terrain",
    group: "operations",
    icon: Waypoints,
    tone: "cyan",
  },
  {
    href: "/direction/sorties-terrain",
    label: "Sorties terrain",
    description: "Kilomètres et temps.",
    permission: "terrain",
    group: "operations",
    icon: Route,
    tone: "orange",
  },
  {
    href: "/direction/temps-titan",
    label: "Suivi des heures",
    description: "Heures par compagnie et volumes operationnels. Refacturation intercompagnies et couts : donnees financieres reservees a l administration.",
    permission: "terrain",
    group: "operations",
    icon: TimerReset,
    tone: "purple",
  },
  {
    href: "/direction/documents",
    label: "Documents",
    description: "Dossiers et pièces.",
    permission: "documents",
    group: "gestion",
    icon: Files,
    tone: "blue",
  },
  {
    href: "/direction/ressources",
    label: "Ressources",
    description: "Employés et flotte.",
    permission: "ressources",
    group: "gestion",
    icon: BriefcaseBusiness,
    tone: "purple",
  },
  {
    href: "/direction/demandes-comptes",
    label: "Gestion des comptes",
    description: "Comptes employés, accès opérationnels et préférences d alertes.",
    permission: "ressources",
    group: "gestion",
    icon: FileStack,
    tone: "purple",
  },
  {
    href: EMPLOYEE_REGISTRY_MODULE_HREF,
    label: "Registre comptes employés",
    description: "Vue lecture seule des accès portail, fiches RH et incohérences.",
    permission: null,
    group: "gestion",
    icon: Users,
    tone: "purple",
  },
  {
    href: "/direction/commissions",
    label: "Livres de ventes autorisés",
    description: "Consultation des livres ouverts par l'administration, sans montants confidentiels.",
    permission: "commissions",
    group: "gestion",
    icon: Target,
    tone: "green",
  },
];

function dedupeModulesByHref(items: ModuleDefinition[]): ModuleDefinition[] {
  const seen = new Set<string>();
  const out: ModuleDefinition[] = [];
  for (const m of items) {
    if (seen.has(m.href)) continue;
    seen.add(m.href);
    out.push(m);
  }
  return out;
}

export default function DirectionDashboardClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading, hasPermission, role, permissions } = useCurrentAccess();
  const [archiveSearch, setArchiveSearch] = useState("");
  const [forceShowLoader, setForceShowLoader] = useState(false);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [pendingAccountRequestsCount, setPendingAccountRequestsCount] = useState(0);
  const [pendingEffectifsScheduleCount, setPendingEffectifsScheduleCount] = useState(0);
  const [alertCenterMeta, setAlertCenterMeta] = useState({
    badgeTotal: 0,
    failed: 0,
    critical: 0,
  });

  const debugShowLoader = searchParams.get("showLoader") === "1";

  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    if (!debugShowLoader) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setForceShowLoader(false);
      return;
    }
    setForceShowLoader(true);
    const timer = window.setTimeout(() => {
      setForceShowLoader(false);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [debugShowLoader]);

  useEffect(() => {
    if (loading || user) {
      return;
    }
    router.replace("/direction/login");
  }, [loading, user, router]);

  useEffect(() => {
    const init = async () => {
      const { data } = await supabase.auth.getSession();
      setAccessToken(data.session?.access_token ?? null);
    };

    void init();
  }, []);

  useEffect(() => {
    if (!accessToken || !user || loading) {
      return;
    }

    const ac = new AbortController();

    const loadPendingBadges = async () => {
      const resetZeros = () => {
        setPendingAccountRequestsCount(0);
        setPendingEffectifsScheduleCount(0);
        setAlertCenterMeta({ badgeTotal: 0, failed: 0, critical: 0 });
      };

      if (role !== "admin" && role !== "direction") {
        resetZeros();
        return;
      }

      try {
        const summaryResponse = await fetch("/api/direction/alert-center/summary", {
          method: "GET",
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          signal: ac.signal,
        });

        if (summaryResponse.ok) {
          const s = (await summaryResponse.json()) as {
            open?: {
              accountRequests?: unknown;
              effectifsScheduleRequests?: unknown;
            };
            failed?: { total?: unknown; smsOrEmail?: unknown };
            criticalUntreated?: { total?: unknown };
            badgeTotal?: unknown;
          };
          const ar = Number(s.open?.accountRequests);
          const ef = Number(s.open?.effectifsScheduleRequests);
          setPendingAccountRequestsCount(Number.isFinite(ar) ? Math.max(0, ar) : 0);
          setPendingEffectifsScheduleCount(Number.isFinite(ef) ? Math.max(0, ef) : 0);
          const bt = Number(s.badgeTotal);
          const fl = Number(s.failed?.smsOrEmail ?? s.failed?.total);
          const cr = Number(s.criticalUntreated?.total);
          setAlertCenterMeta({
            badgeTotal: Number.isFinite(bt) ? Math.max(0, bt) : 0,
            failed: Number.isFinite(fl) ? Math.max(0, fl) : 0,
            critical: Number.isFinite(cr) ? Math.max(0, cr) : 0,
          });
          return;
        }

        resetZeros();
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") {
          return;
        }
        resetZeros();
      }
    };

    void loadPendingBadges();
    return () => {
      ac.abort();
    };
  }, [accessToken, user, role, loading]);

  const isDirectionCoreRole = role === "admin" || role === "direction";

  const HORODATEUR_MODULE_HREF = "/direction/horodateur";

  const visibleModules = useMemo(() => {
    const showEffectifsTile = role === "admin" || role === "direction";
    const fromConfig = MODULES.filter((item) => {
      if (item.href === ALERT_CENTER_HREF && !isDirectionCoreRole) return false;
      if (item.href === EMPLOYEE_REGISTRY_MODULE_HREF && !isDirectionCoreRole) return false;
      if (item.href === EFFECTIFS_MODULE_HREF) return false;
      return item.permission ? hasPermission(item.permission) : true;
    });
    let list = fromConfig;
    if (isDirectionCoreRole && !list.some((m) => m.href === HORODATEUR_MODULE_HREF)) {
      const core = MODULES.find((m) => m.href === HORODATEUR_MODULE_HREF);
      if (core) {
        list = [...list, core];
      }
    }
    if (showEffectifsTile && !list.some((m) => m.href === EFFECTIFS_MODULE_HREF)) {
      const effectifsDef = MODULES.find((m) => m.href === EFFECTIFS_MODULE_HREF);
      if (effectifsDef) {
        const registreIdx = list.findIndex((m) => m.href === "/direction/horodateur/registre");
        if (registreIdx >= 0) {
          list = [
            ...list.slice(0, registreIdx + 1),
            effectifsDef,
            ...list.slice(registreIdx + 1),
          ];
        } else {
          const horoIdx = list.findIndex((m) => m.href === HORODATEUR_MODULE_HREF);
          list =
            horoIdx >= 0
              ? [...list.slice(0, horoIdx + 1), effectifsDef, ...list.slice(horoIdx + 1)]
              : [...list, effectifsDef];
        }
      }
    }
    return dedupeModulesByHref(list);
  }, [hasPermission, role, isDirectionCoreRole]);

  useEffect(() => {
    if (process.env.NODE_ENV !== "development") {
      return;
    }
    console.log("[direction-dashboard-visible-modules]", {
      role,
      permissionsLoading: loading,
      permissions,
      visibleModules: visibleModules.map((m) => m.label),
    });
  }, [role, loading, permissions, visibleModules]);

  const groupedModules = useMemo(
    () =>
      MODULE_GROUPS.map((group) => ({
        ...group,
        modules: visibleModules.filter((item) => item.group === group.id),
      })).filter((group) => group.modules.length > 0),
    [visibleModules]
  );

  const notificationCountByHref = useMemo(
    () =>
      new Map<string, number>([
        [ALERT_CENTER_HREF, alertCenterMeta.badgeTotal],
        ["/direction/demandes-comptes", pendingAccountRequestsCount],
        [EFFECTIFS_MODULE_HREF, pendingEffectifsScheduleCount],
      ]),
    [
      alertCenterMeta.badgeTotal,
      pendingAccountRequestsCount,
      pendingEffectifsScheduleCount,
    ]
  );

  const alertesATraiterSum =
    pendingAccountRequestsCount + pendingEffectifsScheduleCount;

  async function handleLogout() {
    const loginPath = await signOutToSwitchAccount();
    router.push(loginPath);
  }

  function goToArchives(searchValue?: string) {
    const value = (searchValue ?? archiveSearch).trim();
    if (!value) {
      router.push("/direction/livraisons/archives");
      return;
    }
    router.push(`/direction/livraisons/archives?search=${encodeURIComponent(value)}`);
  }

  if (loading || forceShowLoader) {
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
      workspace="direction"
      active="dashboard"
      title="Aujourd'hui"
      subtitle="Décisions du jour pour la direction."
      primaryAction={
        <SecondaryButton onClick={handleLogout}>Se déconnecter</SecondaryButton>
      }
    >
      <div className="horora-today tagora-dashboard-page tagora-dashboard-page--direction">
        <section className="horora-today-hero">
          <p className="horora-today-kicker">Aujourd&apos;hui</p>
          <h2>Ce qui demande une décision</h2>
          <p>
            Les présences, les alertes et les opérations du rôle Direction. Les permissions existantes décident encore de ce qui s&apos;ouvre.
          </p>
        </section>

        {isDirectionCoreRole ? (
          <section className="horora-today-metrics" aria-label="Indicateurs du jour">
            <article>
              <span>À traiter</span>
              <strong>{alertesATraiterSum}</strong>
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
              <strong>{pendingEffectifsScheduleCount}</strong>
            </article>
          </section>
        ) : null}

        <section className="horora-today-shortcuts" aria-label="Raccourcis">
          <a href="/direction/horodateur">Gestion des pointages</a>
          <a href="/employe/horodateur">Mon horodateur</a>
          <a href="/direction/alertes">Centre d&apos;alertes</a>
          <a href="/direction/livraisons">Livraisons</a>
        </section>

        {groupedModules.map((group) => (
          <section key={group.id} className="horora-today-directory">
            <header>
              <h2>{group.title}</h2>
              <p>{group.subtitle}</p>
            </header>
            <ul>
              {group.modules.map((item) => {
                const waiting = notificationCountByHref.get(item.href) ?? 0;
                return (
                  <li key={item.href}>
                    <button
                      type="button"
                      onClick={() =>
                        router.push(
                          item.href === ALERT_CENTER_HREF
                            ? `${ALERT_CENTER_HREF}?status=open`
                            : item.href
                        )
                      }
                    >
                      <span>{item.label}</span>
                      <small>{item.description}</small>
                    </button>
                    {waiting > 0 ? (
                      <TagoraCountBadge
                        aria-label={
                          item.href === ALERT_CENTER_HREF
                            ? `${waiting} alerte(s) (ouvertes, echecs ou critiques non traitees)`
                            : `${waiting} en attente`
                        }
                      >
                        {waiting}
                      </TagoraCountBadge>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        {hasPermission("livraisons") ? (
          <section className="horora-today-directory">
            <header>
              <h2>Documents de livraison et ramassage</h2>
              <p>Archives, preuves, signatures, photos et documents liés.</p>
            </header>
            <form
              className="horora-today-shortcuts direction-dashboard-archive-toolbar"
              onSubmit={(event) => {
                event.preventDefault();
                goToArchives();
              }}
            >
              <input
                type="text"
                className="tagora-input"
                value={archiveSearch}
                onChange={(event) => setArchiveSearch(event.target.value)}
                placeholder="Client, commande ou facture"
              />
              <button type="button" onClick={() => goToArchives("")}>
                Ouvrir les archives
              </button>
              <button type="submit">Chercher un dossier</button>
            </form>
          </section>
        ) : null}
      </div>
    </HororaAppShell>
  );
}
