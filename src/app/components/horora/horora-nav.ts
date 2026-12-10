import type { LucideIcon } from "lucide-react";
import {
  Activity,
  CalendarRange,
  Clock3,
  FileSpreadsheet,
  LayoutDashboard,
  Bell,
  Users,
  UserCog,
  UserRound,
  Wallet,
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
  | "effectifs"
  | "comptes"
  | "employes"
  | "utilisateurs"
  | "notifications";

export type HororaNavGroup = "Aujourd'hui" | "Équipe et temps" | "Rémunération" | "Réglages";

export type HororaNavItem = {
  id: HororaNavId;
  href: string;
  label: string;
  icon: LucideIcon;
  group: HororaNavGroup;
};

const EMPLOYEE_NAV: HororaNavItem[] = [
  { id: "dashboard", href: "/employe/dashboard", label: "Aujourd'hui", icon: LayoutDashboard, group: "Aujourd'hui" },
  { id: "punch", href: "/employe/horodateur", label: "Pointage", icon: Clock3, group: "Équipe et temps" },
  { id: "profil", href: "/employe/profil", label: "Profil", icon: UserRound, group: "Équipe et temps" },
];

const DIRECTION_NAV: HororaNavItem[] = [
  { id: "dashboard", href: "/direction/dashboard", label: "Aujourd'hui", icon: LayoutDashboard, group: "Aujourd'hui" },
  { id: "live", href: "/direction/horodateur", label: "Horodateur live", icon: Activity, group: "Équipe et temps" },
  { id: "registre", href: "/direction/horodateur/registre", label: "Registre", icon: FileSpreadsheet, group: "Équipe et temps" },
  { id: "quarts", href: "/direction/horodateur/quarts", label: "Quarts passés", icon: CalendarRange, group: "Équipe et temps" },
  { id: "effectifs", href: "/direction/effectifs", label: "Effectifs", icon: Users, group: "Équipe et temps" },
  { id: "paie", href: "/direction/horodateur/rapport-comptable", label: "Rapport comptable", icon: Wallet, group: "Rémunération" },
  { id: "comptes", href: "/direction/demandes-comptes", label: "Comptes", icon: UserRound, group: "Réglages" },
];

const ADMIN_NAV: HororaNavItem[] = [
  { id: "dashboard", href: "/admin/dashboard", label: "Aujourd'hui", icon: LayoutDashboard, group: "Aujourd'hui" },
  { id: "live", href: "/direction/horodateur", label: "Horodateur live", icon: Activity, group: "Équipe et temps" },
  { id: "registre", href: "/direction/horodateur/registre", label: "Registre", icon: FileSpreadsheet, group: "Équipe et temps" },
  { id: "quarts", href: "/direction/horodateur/quarts", label: "Quarts passés", icon: CalendarRange, group: "Équipe et temps" },
  { id: "employes", href: "/direction/ressources/employes", label: "Employés", icon: Users, group: "Équipe et temps" },
  { id: "paie", href: "/direction/horodateur/rapport-comptable", label: "Rapport comptable", icon: Wallet, group: "Rémunération" },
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
