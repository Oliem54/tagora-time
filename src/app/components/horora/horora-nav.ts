import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Bell,
  BookOpen,
  Briefcase,
  CalendarRange,
  Car,
  Clock3,
  FileSpreadsheet,
  Files,
  LayoutDashboard,
  Package,
  Receipt,
  Route,
  Target,
  Truck,
  Users,
  UserCog,
  UserRound,
  Wallet,
  Waypoints,
  Wrench,
} from "lucide-react";

export type HororaWorkspace = "employe" | "direction" | "admin";

export type HororaNavId =
  | "dashboard"
  | "punch"
  | "profil"
  | "live"
  | "registre"
  | "quarts"
  | "paie"
  | "commissions"
  | "livres"
  | "historiqueFinancier"
  | "paieSynthese"
  | "ventilation"
  | "journalCouts"
  | "facturation"
  | "remuneration"
  | "alertes"
  | "effectifs"
  | "comptes"
  | "employes"
  | "utilisateurs"
  | "notifications"
  | "livraisons"
  | "ramassages"
  | "terrain"
  | "sorties"
  | "sav"
  | "documents"
  | "ressources"
  | "vehicules"
  | "livre";

export type HororaNavGroup =
  | "Aujourd'hui"
  | "Équipe et temps"
  | "Opérations"
  | "Rémunération"
  | "Réglages";

export type HororaNavItem = {
  id: HororaNavId;
  href: string;
  label: string;
  icon: LucideIcon;
  group: HororaNavGroup;
};

const OPERATIONS_DIRECTION: HororaNavItem[] = [
  { id: "livraisons", href: "/direction/livraisons", label: "Livraisons", icon: Truck, group: "Opérations" },
  { id: "ramassages", href: "/direction/ramassages", label: "Ramassages", icon: Package, group: "Opérations" },
  { id: "terrain", href: "/direction/terrain", label: "Terrain", icon: Waypoints, group: "Opérations" },
  { id: "sorties", href: "/direction/sorties-terrain", label: "Sorties", icon: Route, group: "Opérations" },
  { id: "sav", href: "/direction/sav", label: "SAV", icon: Wrench, group: "Opérations" },
  { id: "documents", href: "/direction/documents", label: "Documents", icon: Files, group: "Opérations" },
  { id: "ressources", href: "/direction/ressources", label: "Ressources", icon: Briefcase, group: "Opérations" },
  { id: "vehicules", href: "/direction/ressources/vehicules", label: "Véhicules", icon: Car, group: "Opérations" },
];

const PERSONAL_PUNCH_NAV: HororaNavItem = {
  id: "punch",
  href: "/employe/horodateur",
  label: "Mon horodateur",
  icon: Clock3,
  group: "Aujourd'hui",
};

const TEAM_PUNCH_NAV: HororaNavItem = {
  id: "live",
  href: "/direction/horodateur",
  label: "Gestion des pointages",
  icon: Activity,
  group: "Équipe et temps",
};

const EMPLOYEE_NAV: HororaNavItem[] = [
  { id: "dashboard", href: "/employe/dashboard", label: "Aujourd'hui", icon: LayoutDashboard, group: "Aujourd'hui" },
  PERSONAL_PUNCH_NAV,
  { id: "profil", href: "/employe/profil", label: "Profil", icon: UserRound, group: "Équipe et temps" },
  { id: "effectifs", href: "/employe/effectifs", label: "Mon horaire", icon: CalendarRange, group: "Équipe et temps" },
  { id: "livraisons", href: "/employe/livraisons", label: "Livraisons", icon: Truck, group: "Opérations" },
  { id: "ramassages", href: "/employe/livraisons?view=ramassages", label: "Ramassages", icon: Package, group: "Opérations" },
  { id: "terrain", href: "/employe/terrain", label: "Terrain", icon: Waypoints, group: "Opérations" },
  { id: "documents", href: "/employe/documents", label: "Documents", icon: Files, group: "Opérations" },
  { id: "livre", href: "/employe/mon-livre", label: "Mon livre", icon: BookOpen, group: "Opérations" },
];

const DIRECTION_NAV: HororaNavItem[] = [
  { id: "dashboard", href: "/direction/dashboard", label: "Aujourd'hui", icon: LayoutDashboard, group: "Aujourd'hui" },
  { id: "alertes", href: "/direction/alertes", label: "Centre d'alertes", icon: Bell, group: "Aujourd'hui" },
  PERSONAL_PUNCH_NAV,
  TEAM_PUNCH_NAV,
  { id: "registre", href: "/direction/horodateur/registre", label: "Registre", icon: FileSpreadsheet, group: "Équipe et temps" },
  { id: "quarts", href: "/direction/horodateur/quarts", label: "Quarts passés", icon: CalendarRange, group: "Équipe et temps" },
  { id: "effectifs", href: "/direction/effectifs", label: "Effectifs", icon: Users, group: "Équipe et temps" },
  ...OPERATIONS_DIRECTION,
  { id: "historiqueFinancier", href: "/direction/finances/historique", label: "Historique financier", icon: FileSpreadsheet, group: "Rémunération" },
  { id: "paie", href: "/direction/horodateur/rapport-comptable", label: "Rapport comptable", icon: Wallet, group: "Rémunération" },
  { id: "comptes", href: "/direction/demandes-comptes", label: "Comptes", icon: UserRound, group: "Réglages" },
];

const ADMIN_REMUNERATION: HororaNavItem[] = [
  { id: "commissions", href: "/admin/commissions", label: "Commissions et objectifs", icon: Target, group: "Rémunération" },
  { id: "livres", href: "/direction/commissions", label: "Livres de ventes", icon: BookOpen, group: "Rémunération" },
  { id: "historiqueFinancier", href: "/direction/finances/historique", label: "Historique financier", icon: FileSpreadsheet, group: "Rémunération" },
  { id: "paieSynthese", href: "/admin/paie", label: "Paie", icon: Receipt, group: "Rémunération" },
  { id: "ventilation", href: "/admin/paie-compagnies", label: "Répartition Oliem / Titan", icon: Receipt, group: "Rémunération" },
  { id: "journalCouts", href: "/admin/temps-titan-finance", label: "Journal des heures et coûts", icon: Wallet, group: "Rémunération" },
  { id: "facturation", href: "/admin/facturation-titan", label: "Refacturation", icon: Wallet, group: "Rémunération" },
  { id: "remuneration", href: "/admin/remuneration", label: "Finance", icon: Wallet, group: "Rémunération" },
  { id: "paie", href: "/direction/horodateur/rapport-comptable", label: "Rapport comptable", icon: FileSpreadsheet, group: "Rémunération" },
];

const ADMIN_NAV: HororaNavItem[] = [
  { id: "dashboard", href: "/admin/dashboard", label: "Aujourd'hui", icon: LayoutDashboard, group: "Aujourd'hui" },
  { id: "alertes", href: "/direction/alertes", label: "Centre d'alertes", icon: Bell, group: "Aujourd'hui" },
  PERSONAL_PUNCH_NAV,
  TEAM_PUNCH_NAV,
  { id: "registre", href: "/direction/horodateur/registre", label: "Registre", icon: FileSpreadsheet, group: "Équipe et temps" },
  { id: "quarts", href: "/direction/horodateur/quarts", label: "Quarts passés", icon: CalendarRange, group: "Équipe et temps" },
  { id: "employes", href: "/direction/ressources/employes", label: "Employés", icon: Users, group: "Équipe et temps" },
  ...OPERATIONS_DIRECTION,
  ...ADMIN_REMUNERATION,
  { id: "notifications", href: "/admin/notifications", label: "Notifications et SMS", icon: Bell, group: "Réglages" },
  { id: "utilisateurs", href: "/admin/utilisateurs", label: "Utilisateurs", icon: UserCog, group: "Réglages" },
  { id: "comptes", href: "/direction/demandes-comptes", label: "Comptes", icon: UserRound, group: "Réglages" },
];

export function hororaNavForWorkspace(workspace: HororaWorkspace): HororaNavItem[] {
  if (workspace === "employe") return EMPLOYEE_NAV;
  if (workspace === "admin") return ADMIN_NAV;
  return DIRECTION_NAV;
}

export function hororaWorkspaceHome(workspace: HororaWorkspace): string {
  if (workspace === "employe") return "/employe/dashboard";
  if (workspace === "admin") return "/admin/dashboard";
  return "/direction/dashboard";
}

export function hororaWorkspaceLabel(workspace: HororaWorkspace): string {
  if (workspace === "employe") return "Employé";
  if (workspace === "admin") return "Admin";
  return "Direction";
}
