import HororaAppShell from "@/app/components/horora/HororaAppShell";

import NotificationCenterClient from "./NotificationCenterClient";

export default function AdminNotificationsPage() {
  return (
    <HororaAppShell
      workspace="admin"
      active="notifications"
      title="Notifications et SMS"
      subtitle="Paramètres · Qui est alerté, pour quel pointage, et par quel canal."
    >
      <NotificationCenterClient />
    </HororaAppShell>
  );
}
