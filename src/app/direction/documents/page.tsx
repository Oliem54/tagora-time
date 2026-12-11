"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import HororaAppShell from "@/app/components/horora/HororaAppShell";
import TagoraLoadingScreen from "@/app/components/ui/TagoraLoadingScreen";
import { useCurrentAccess } from "@/app/hooks/useCurrentAccess";
import { signOutToSwitchAccount } from "@/app/lib/auth/password-mfa.client";
import SecondaryButton from "@/app/components/ui/SecondaryButton";

export default function DirectionDocumentsPage() {
  const router = useRouter();
  const { user, loading, role } = useCurrentAccess();
  const [archiveSearch, setArchiveSearch] = useState("");

  function openArchives(searchValue?: string) {
    const value = (searchValue ?? archiveSearch).trim();
    if (!value) {
      router.push("/direction/livraisons/archives");
      return;
    }
    router.push(`/direction/livraisons/archives?search=${encodeURIComponent(value)}`);
  }

  if (loading) {
    return <TagoraLoadingScreen isLoading message="Chargement des documents..." fullScreen />;
  }

  if (!user) return null;

  return (
    <HororaAppShell
      workspace="direction"
      active="documents"
      title="Documents et preuves"
      subtitle="Les preuves se consultent dans les archives de livraison et de ramassage."
      primaryAction={
        <SecondaryButton
          onClick={() => {
            void signOutToSwitchAccount().then((loginPath) => router.push(loginPath));
          }}
        >
          Se déconnecter
        </SecondaryButton>
      }
    >
      <div className="horora-today">
        <section className="horora-today-hero">
          <p className="horora-today-kicker">Documents</p>
          <h2>Preuves déjà enregistrées</h2>
          <p>
            Photos, signatures, factures et documents liés vivent avec l&apos;opération. Cette page
            ouvre ces archives. Elle n&apos;affiche pas une liste vide à la place.
          </p>
        </section>
        {role === "direction" || role === "admin" ? (
          <form
            className="horora-today-shortcuts"
            onSubmit={(event) => {
              event.preventDefault();
              openArchives();
            }}
          >
            <input
              type="search"
              className="tagora-input"
              value={archiveSearch}
              onChange={(event) => setArchiveSearch(event.target.value)}
              placeholder="Client, commande, facture ou adresse"
              aria-label="Recherche dans les archives"
            />
            <button type="submit">Chercher</button>
            <button type="button" onClick={() => openArchives("")}>
              Ouvrir les archives
            </button>
          </form>
        ) : (
          <p>La consultation des archives demande un rôle Direction ou Admin.</p>
        )}
      </div>
    </HororaAppShell>
  );
}
