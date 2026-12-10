"use client";

import { useState } from "react";

import { hororaNexusSessionRequestInit } from "@/app/lib/auth/horora-nexus-session.client";
import type { InteractiveChoice } from "@/app/lib/horodateur-premium-2027/interactive-choices.shared";

type Initial = {
  state: "ready" | "used" | "expired" | "invalid";
  message: string;
  choices: Array<{ choice: InteractiveChoice; label: string }>;
};

export default function SmsReplyClient({ token, initial }: { token: string; initial: Initial }) {
  const [message, setMessage] = useState(initial.message);
  const [done, setDone] = useState(initial.state !== "ready");
  const [otherTime, setOtherTime] = useState("");
  const [pending, setPending] = useState<InteractiveChoice | null>(null);

  async function choose(choice: InteractiveChoice) {
    setPending(choice);
    const response = await fetch(
      `/api/horodateur/sms-action/${encodeURIComponent(token)}`,
      hororaNexusSessionRequestInit({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          choice,
          declaredTime: choice === "other_time" ? otherTime : null,
        }),
      })
    );
    const body = (await response.json().catch(() => null)) as {
      error?: string;
      message?: string;
      href?: string;
    } | null;
    setPending(null);
    if (!response.ok) {
      setMessage(body?.error ?? "La réponse n'a pas été enregistrée.");
      return;
    }
    if (body?.href) {
      window.location.assign(body.href);
      return;
    }
    setDone(true);
    setMessage(body?.message ?? "Réponse enregistrée.");
  }

  return (
    <main style={{ maxWidth: 520, margin: "40px auto", padding: 24, fontFamily: "inherit" }}>
      <p style={{ letterSpacing: "0.08em", fontSize: 12, color: "#5c6b7a" }}>HORORA</p>
      <h1 style={{ fontSize: 28, margin: "8px 0 12px" }}>Votre pointage</h1>
      <p>{message}</p>
      {!done && (
        <div style={{ display: "grid", gap: 10, marginTop: 20 }}>
          {initial.choices.map((choice) => (
            <button
              key={choice.choice}
              type="button"
              disabled={pending !== null}
              onClick={() => void choose(choice.choice)}
              style={{
                textAlign: "left",
                padding: "14px 16px",
                borderRadius: 12,
                border: "1px solid #d5dde6",
                background: "#fff",
                fontSize: 16,
              }}
            >
              {choice.label}
            </button>
          ))}
          {initial.choices.some((choice) => choice.choice === "other_time") && (
            <label>
              Autre heure
              <input
                type="time"
                value={otherTime}
                onChange={(event) => setOtherTime(event.target.value)}
                style={{ display: "block", marginTop: 6, fontSize: 16 }}
              />
            </label>
          )}
        </div>
      )}
    </main>
  );
}
