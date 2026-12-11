import HororaAppShell from "@/app/components/horora/HororaAppShell";

const LINKS = [
  {
    href: "/direction/ressources/employes",
    label: "Employés et chauffeurs",
    detail: "Fiches, activation et horaire de l'équipe.",
  },
  {
    href: "/direction/ressources/vehicules",
    label: "Véhicules",
    detail: "Flotte utilisée par les livraisons et le terrain.",
  },
  {
    href: "/direction/ressources/remorques",
    label: "Remorques",
    detail: "Parc rattaché aux mêmes opérations.",
  },
  {
    href: "/direction/ressources/bases-gps",
    label: "Zones GPS",
    detail: "Bases autorisées pour le pointage. Aucune zone n'est créée depuis cet écran.",
  },
];

export default function Page() {
  return (
    <HororaAppShell
      workspace="direction"
      active="ressources"
      title="Ressources"
      subtitle="Employés, flotte et zones GPS restent des parcours distincts."
    >
      <section className="horora-today-directory">
        <header>
          <h2>Ouvrir une ressource</h2>
          <p>Les fiches, les véhicules et les zones conservent leurs données actuelles.</p>
        </header>
        <ul>
          {LINKS.map((item) => (
            <li key={item.href}>
              <a href={item.href}>
                <span>{item.label}</span>
                <small>{item.detail}</small>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </HororaAppShell>
  );
}
