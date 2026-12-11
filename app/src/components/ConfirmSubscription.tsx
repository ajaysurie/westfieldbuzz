"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export function ConfirmSubscription({ token }: { token: string }) {
  const router = useRouter();
  const [state, setState] = useState<"ready" | "working" | "invalid" | "unavailable">(
    token ? "ready" : "invalid"
  );

  async function confirm() {
    setState("working");
    try {
      const response = await fetch("/api/subscriptions/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok && body.ok) {
        router.replace(`/subscribe/confirmed?status=${encodeURIComponent(body.status)}`);
        return;
      }
      setState(response.status >= 500 ? "unavailable" : "invalid");
    } catch {
      setState("unavailable");
    }
  }

  if (state === "invalid") {
    return (
      <>
        <h1>That link didn&apos;t work.</h1>
        <p>It may have expired. Sign up again and we&apos;ll send you a new one.</p>
        <Link href="/subscribe" className="btn btn-primary">Sign up again</Link>
      </>
    );
  }

  if (state === "unavailable") {
    return (
      <>
        <h1>That didn&apos;t go through.</h1>
        <p>Your link still works. Try again in a moment.</p>
        <button className="btn btn-primary" type="button" onClick={confirm}>Try again</button>
      </>
    );
  }

  return (
    <>
      <h1>Confirm your Friday list</h1>
      <p>A short list of local events, in your inbox every Friday morning.</p>
      <button className="btn btn-primary" type="button" onClick={confirm} disabled={state === "working"}>
        {state === "working" ? "Confirming…" : "Yes, confirm"}
      </button>
    </>
  );
}
