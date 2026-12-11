import type { Metadata } from "next";
import Link from "next/link";
import { FRIDAY_EXPECTATIONS } from "@/lib/friday";

export const metadata: Metadata = {
  title: "You're on the list",
  robots: { index: false },
};

export default async function SubscriptionConfirmedPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { status } = await searchParams;
  const confirmed = status === "confirmed" || status === "already-confirmed";

  if (!confirmed) {
    return (
      <div className="notice-page">
        <p className="eyebrow">Friday email</p>
        <h1>That link didn&apos;t work.</h1>
        <p>It may have expired. Sign up again and we&apos;ll send you a new one.</p>
        <Link href="/subscribe" className="btn btn-primary">Sign up again</Link>
      </div>
    );
  }

  return (
    <div className="notice-page">
      <span className="notice-page__mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </span>
      <h1>You&apos;re on the list.</h1>
      <p>Your first email arrives Friday morning.</p>
      <dl className="notice-page__facts">
        {FRIDAY_EXPECTATIONS.map((item) => (
          <div key={item.label}>
            <dt>{item.label}</dt>
            <dd>{item.value}</dd>
          </div>
        ))}
      </dl>
      <Link href="/" className="btn btn-primary">See what&apos;s on this week</Link>
    </div>
  );
}
