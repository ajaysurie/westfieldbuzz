"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export function ConfirmSubscription({ token }: { token: string }) {
  const router = useRouter();
  const [state, setState] = useState<"ready" | "working" | "error">(
    token ? "ready" : "error"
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
      if (!response.ok || !body.ok) throw new Error("Confirmation failed");
      router.replace(`/subscribe/confirmed?status=${encodeURIComponent(body.status)}`);
    } catch {
      setState("error");
    }
  }

  if (state === "error") {
    return (
      <>
        <h1>That link didn&apos;t work.</h1>
        <p>It may have expired. Sign up again and we&apos;ll send you a new one.</p>
        <Link href="/subscribe" className="btn btn-primary">Sign up again</Link>
      </>
    );
  }

  return (
    <>
      <h1>Confirm your Friday email</h1>
      <p>One short list of local events, every Friday morning.</p>
      <button className="btn btn-primary" type="button" onClick={confirm} disabled={state === "working"}>
        {state === "working" ? "Confirming…" : "Confirm my Friday list"}
      </button>
    </>
  );
}
