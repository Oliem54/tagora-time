"use client";

import { LOCAL_E2E_DAY, LOCAL_E2E_PERSONAS } from "@/app/lib/auth/horora-local-e2e-persona.shared";

const LINKS: Record<(typeof LOCAL_E2E_PERSONAS)[number], { href: string; label: string }[]> = {
  admin: [{ href: "/admin/commissions", label: "Commissions administration" }],
  admin_limite: [{ href: "/admin/commissions", label: "Commissions administration limitees" }],
  direction: [
    { href: "/direction/commissions", label: "Livres de commissions" },
    { href: `/direction/livraisons/jour?date=${LOCAL_E2E_DAY}`, label: "Journee de livraison" },
    { href: "/direction/livraisons/archives", label: "Archives" },
  ],
  livreur: [
    { href: "/employe/mon-livre", label: "Mon livre" },
    { href: `/employe/livraisons/jour?date=${LOCAL_E2E_DAY}`, label: "Journee de livraison" },
  ],
  sans_livraison: [
    { href: "/employe/mon-livre", label: "Mon livre" },
    { href: `/employe/livraisons/jour?date=${LOCAL_E2E_DAY}`, label: "Journee de livraison" },
  ],
};

export default function LocalE2eSwitcher() {
  async function choose(persona: (typeof LOCAL_E2E_PERSONAS)[number]) {
    const response = await fetch("/api/local-e2e/persona", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ persona }),
    });
    if (!response.ok) return;
    window.location.assign(LINKS[persona][0].href);
  }

  return (
    <main className="page-container">
      <h1>Exercice HORORA isole</h1>
      <p>
        Identites fictives, en memoire, uniquement pendant que la fixture locale est ouverte.
        Aucune ecriture reelle.
      </p>
      <ul>
        {LOCAL_E2E_PERSONAS.map((persona) => (
          <li key={persona}>
            <button type="button" onClick={() => choose(persona)}>
              {persona}
            </button>
            <span>
              {LINKS[persona].map((link) => link.label).join(" · ")}
            </span>
          </li>
        ))}
      </ul>
    </main>
  );
}
