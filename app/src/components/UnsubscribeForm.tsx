"use client";

import { useState } from "react";
import Link from "next/link";

export function UnsubscribeForm({ token }: { token: string }) {
  const [state, setState] = useState<"ready" | "working" | "done" | "invalid" | "unavailable">(
    token ? "ready" : "invalid"
  );

  async function submit() {
    setState("working");
    try {
      const response = await fetch("/api/subscriptions/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok && body.ok) setState("done");
      else setState(response.status >= 500 ? "unavailable" : "invalid");
    } catch {
      setState("unavailable");
    }
  }

  if (state === "done") {
    return (
      <>
        <h1>You&apos;re unsubscribed.</h1>
        <p>You won&apos;t get another Friday email. The site is still here whenever you need it.</p>
        <Link href="/" className="btn btn-primary">See what&apos;s on this week</Link>
      </>
    );
  }

  if (state === "invalid") {
    return (
      <>
        <h1>That link didn&apos;t work.</h1>
        <p>It may have expired. Reply to any Friday email and we&apos;ll take you off the list.</p>
        <Link href="/" className="btn btn-primary">Back to Westfield Buzz</Link>
      </>
    );
  }

  if (state === "unavailable") {
    return (
      <>
        <h1>That didn&apos;t go through.</h1>
        <p>Your link still works. Try again in a moment.</p>
        <button className="btn btn-primary" type="button" onClick={submit}>Try again</button>
      </>
    );
  }

  return (
    <>
      <h1>Stop the Friday email?</h1>
      <p>It stops right away. The site stays free to browse.</p>
      <button className="btn btn-primary" type="button" onClick={submit} disabled={state === "working"}>
        {state === "working" ? "Unsubscribing…" : "Unsubscribe me"}
      </button>
    </>
  );
}
