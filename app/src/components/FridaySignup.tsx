"use client";

import { FormEvent, useState } from "react";
import { useAuth } from "@/lib/auth";

type SignupState = "idle" | "submitting" | "success" | "error";

const IDLE_NOTE = "We'll send one email to confirm.";
const GENERIC_ERROR = "Something went wrong. Please try again in a minute.";

export function FridaySignup() {
  const { user } = useAuth();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<SignupState>("idle");
  const [message, setMessage] = useState(IDLE_NOTE);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState("submitting");
    try {
      const normalizedEmail = email.trim().toLowerCase();
      // The token only links a matching signed-in account; signup works without it.
      const token = user?.emailVerified && user.email?.trim().toLowerCase() === normalizedEmail
        ? await user.getIdToken().catch(() => null)
        : null;
      const response = await fetch("/api/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ email }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setState("error");
        setMessage(typeof body.message === "string" && body.message ? body.message : GENERIC_ERROR);
        return;
      }
      setState("success");
    } catch {
      setState("error");
      setMessage(GENERIC_ERROR);
    }
  }

  if (state === "success") {
    return (
      <div className="friday-signup friday-signup--success" role="status" aria-live="polite">
        <strong>Check your inbox.</strong>
        <small>
          If {email.trim()} isn&apos;t on the list yet, a confirmation link is on its way. It works for 48 hours.
          Not there? Check spam, or{" "}
          <button
            type="button"
            className="friday-signup__retry"
            onClick={() => { setState("idle"); setMessage(IDLE_NOTE); }}
          >
            use a different email
          </button>.
        </small>
      </div>
    );
  }

  return (
    <form className="friday-signup" onSubmit={submit} aria-label="Friday email signup">
      <label htmlFor="friday-email">Email address</label>
      <div>
        <input
          id="friday-email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={state === "submitting"}
          required
        />
        <button type="submit" disabled={state === "submitting"}>
          {state === "submitting" ? "Sending…" : "Get the list"}
        </button>
      </div>
      <small className={state === "error" ? "friday-signup__error" : undefined} aria-live="polite">
        {message}
      </small>
    </form>
  );
}
