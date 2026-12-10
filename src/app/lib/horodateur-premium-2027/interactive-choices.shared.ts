export const INTERACTIVE_PUNCH_EVENTS = [
  "quart_debut",
  "quart_fin",
  "pause_debut",
  "pause_fin",
  "dinner_debut",
  "dinner_fin",
] as const;

export type InteractivePunchEvent = (typeof INTERACTIVE_PUNCH_EVENTS)[number];

export const INTERACTIVE_CHOICES = [
  "scheduled",
  "now",
  "still",
  "later",
  "not_started",
  "other_time",
  "confirm_scheduled",
  "moved",
  "verify",
] as const;

export type InteractiveChoice = (typeof INTERACTIVE_CHOICES)[number];

export type InteractiveAudience = "employee" | "direction";

export type InteractiveChoiceOption = {
  choice: InteractiveChoice;
  label: string;
  effect: "redirect_to_existing_punch" | "declaration_only" | "keep_open" | "review_only";
  consumesToken: boolean;
};

function clockLabel(scheduledLabel: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(scheduledLabel.trim());
  if (!match) return scheduledLabel;
  const hour = Number(match[1]);
  const minute = match[2];
  return `${hour} h ${minute}`;
}

export function interactiveChoices(options: {
  audience: InteractiveAudience;
  eventType: InteractivePunchEvent;
  scheduledLabel: string;
}): InteractiveChoiceOption[] {
  const time = clockLabel(options.scheduledLabel);

  if (options.audience === "direction") {
    if (options.eventType === "quart_debut" || options.eventType === "quart_fin") {
      return [
        {
          choice: "still",
          label: options.eventType === "quart_fin" ? "Il travaille encore." : "Il n'a pas encore commencé.",
          effect: "keep_open",
          consumesToken: true,
        },
        {
          choice: "confirm_scheduled",
          label:
            options.eventType === "quart_fin"
              ? `Je confirme sa fin à ${time}.`
              : `Je confirme son entrée à ${time}.`,
          effect: "declaration_only",
          consumesToken: true,
        },
        { choice: "verify", label: "Je dois vérifier.", effect: "review_only", consumesToken: true },
      ];
    }
    const meal = options.eventType.startsWith("dinner");
    const start = options.eventType.endsWith("_debut");
    return [
      {
        choice: "still",
        label: meal ? "Il est encore en dîner." : "Il est encore en pause.",
        effect: "keep_open",
        consumesToken: true,
      },
      {
        choice: "confirm_scheduled",
        label: start
          ? meal
            ? `Je confirme le début de son dîner à ${time}.`
            : `Je confirme le début de sa pause à ${time}.`
          : meal
            ? `Je confirme son retour de dîner à ${time}.`
            : `Je confirme son retour de pause à ${time}.`,
        effect: "declaration_only",
        consumesToken: true,
      },
      {
        choice: "moved",
        label: meal ? "Son dîner a été déplacé." : "Sa pause a été déplacée.",
        effect: "declaration_only",
        consumesToken: true,
      },
      { choice: "verify", label: "Je dois vérifier.", effect: "review_only", consumesToken: true },
    ];
  }

  if (options.eventType === "quart_debut") {
    return [
      { choice: "scheduled", label: `J'ai commencé à ${time}.`, effect: "declaration_only", consumesToken: true },
      { choice: "now", label: "Je commence maintenant.", effect: "redirect_to_existing_punch", consumesToken: false },
      { choice: "not_started", label: "Je n'ai pas encore commencé.", effect: "keep_open", consumesToken: true },
      { choice: "other_time", label: "J'ai commencé à une autre heure.", effect: "declaration_only", consumesToken: true },
    ];
  }
  if (options.eventType === "quart_fin") {
    return [
      { choice: "scheduled", label: `J'ai terminé à ${time}.`, effect: "declaration_only", consumesToken: true },
      { choice: "now", label: "Je termine maintenant.", effect: "redirect_to_existing_punch", consumesToken: false },
      { choice: "still", label: "Je travaille encore.", effect: "keep_open", consumesToken: true },
      { choice: "other_time", label: "J'ai terminé à une autre heure.", effect: "declaration_only", consumesToken: true },
    ];
  }
  if (options.eventType === "dinner_debut" || options.eventType === "pause_debut") {
    const meal = options.eventType === "dinner_debut";
    return [
      {
        choice: "scheduled",
        label: meal ? `J'ai commencé à ${time}.` : `J'ai commencé à ${time}.`,
        effect: "declaration_only",
        consumesToken: true,
      },
      {
        choice: "now",
        label: meal ? "Je commence maintenant." : "Je commence maintenant.",
        effect: "redirect_to_existing_punch",
        consumesToken: false,
      },
      {
        choice: "later",
        label: meal ? "Je prends mon dîner plus tard." : "Je prends ma pause plus tard.",
        effect: "keep_open",
        consumesToken: true,
      },
      {
        choice: "other_time",
        label: "J'ai commencé à une autre heure.",
        effect: "declaration_only",
        consumesToken: true,
      },
    ];
  }
  const meal = options.eventType === "dinner_fin";
  return [
    {
      choice: "scheduled",
      label: meal ? `J'ai repris à ${time}.` : `J'ai repris à ${time}.`,
      effect: "declaration_only",
      consumesToken: true,
    },
    {
      choice: "now",
      label: "Je reprends maintenant.",
      effect: "redirect_to_existing_punch",
      consumesToken: false,
    },
    {
      choice: "still",
      label: meal ? "Je suis encore en dîner." : "Je suis encore en pause.",
      effect: "keep_open",
      consumesToken: true,
    },
    {
      choice: "other_time",
      label: "J'ai repris à une autre heure.",
      effect: "declaration_only",
      consumesToken: true,
    },
  ];
}

export function choiceStopsReminders(choice: InteractiveChoice): boolean {
  return choice !== "now" && choice !== "verify";
}

export function isInteractivePunchEvent(value: string): value is InteractivePunchEvent {
  return (INTERACTIVE_PUNCH_EVENTS as readonly string[]).includes(value);
}
