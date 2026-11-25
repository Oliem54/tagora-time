import type { Metadata } from "next";
import AdminUsersPermissionsClient from "./AdminUsersPermissionsClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Utilisateurs et permissions",
  description:
    "Lecture seule de l'annuaire HORORA. Aucune case n'enregistre une permission.",
};

export default function AdminUsersPermissionsPage() {
  return <AdminUsersPermissionsClient />;
}
