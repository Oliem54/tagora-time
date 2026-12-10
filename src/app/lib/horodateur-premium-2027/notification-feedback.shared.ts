export type SmsReplyBody = {
  error?: string;
  message?: string;
  href?: string;
};

export type SmsReplyFeedback =
  | { phase: "pending"; message: "Enregistrement…"; done: false; href: null }
  | { phase: "redirect"; message: string; done: false; href: string }
  | { phase: "saved"; message: string; done: true; href: null }
  | { phase: "retry"; message: string; done: false; href: null };

export function smsReplyPending(): SmsReplyFeedback {
  return { phase: "pending", message: "Enregistrement…", done: false, href: null };
}

export function smsReplyFeedback(input: {
  networkError: boolean;
  ok: boolean;
  body: SmsReplyBody | null;
}): SmsReplyFeedback {
  if (input.networkError) {
    return {
      phase: "retry",
      message:
        "La connexion a été interrompue. La réponse n'a pas été enregistrée. Vous pouvez réessayer.",
      done: false,
      href: null,
    };
  }
  if (!input.ok) {
    return {
      phase: "retry",
      message: input.body?.error?.trim() || "La réponse n'a pas été enregistrée.",
      done: false,
      href: null,
    };
  }
  const href = input.body?.href?.trim() || "";
  if (href) {
    return {
      phase: "redirect",
      message:
        input.body?.message?.trim() ||
        "Le pointage réel se fait dans HORORA, avec l'heure du serveur et les contrôles habituels.",
      done: false,
      href,
    };
  }
  return {
    phase: "saved",
    message:
      input.body?.message?.trim() ||
      "Déclaration enregistrée. Elle reste distincte d'un pointage physique et n'est pas approuvée automatiquement.",
    done: true,
    href: null,
  };
}

export type CenterLoadFeedback = {
  phase: "ready" | "error";
  message: string;
};

export function centerLoadFeedback(input: {
  ok: boolean;
  configPresent: boolean;
  persisted: boolean;
  error: string | null;
  keepMessage?: string | null;
}): CenterLoadFeedback {
  if (!input.ok || !input.configPresent) {
    return {
      phase: "error",
      message:
        input.error?.trim() ||
        "Accès refusé. Seul un administrateur HORORA peut configurer ces alertes.",
    };
  }
  if (input.keepMessage?.trim()) {
    return { phase: "ready", message: input.keepMessage.trim() };
  }
  return {
    phase: "ready",
    message: input.persisted
      ? "Configuration enregistrée."
      : "Configuration proposée, pas encore enregistrée.",
  };
}

export function centerTransportError(): CenterLoadFeedback {
  return {
    phase: "error",
    message: "Le centre n'a pas pu être chargé. Réessayez.",
  };
}

export function centerSaveConfirmation(): string {
  return "Enregistré. Les prochains rappels utiliseront ces règles, sans rattrapage des SMS passés.";
}
