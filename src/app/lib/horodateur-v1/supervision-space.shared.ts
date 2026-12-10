export type SupervisionSpace = "service" | "review" | "history";

export const SUPERVISION_SPACES: Array<{ id: SupervisionSpace; label: string }> = [
  { id: "service", label: "En service" },
  { id: "review", label: "À vérifier" },
  { id: "history", label: "Historique" },
];

export function rowBelongsToSupervisionSpace(input: {
  space: SupervisionSpace;
  working: boolean;
  needsAttention: boolean;
}): boolean {
  if (input.space === "service") return input.working;
  if (input.space === "review") return input.needsAttention;
  return !input.working && !input.needsAttention;
}

export function officialShiftStatusLabel(status: string | null | undefined): string {
  switch ((status ?? "").trim()) {
    case "":
      return "";
    case "en_attente":
      return "Total officiel en attente de clôture";
    case "ouvert":
    case "open":
      return "Quart ouvert";
    case "cloture":
    case "ferme":
    case "closed":
    case "termine":
      return "Quart terminé";
    default:
      return "Statut du quart enregistré";
  }
}
