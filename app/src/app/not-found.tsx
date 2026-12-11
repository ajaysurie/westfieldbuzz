import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page not found",
};

export default function NotFound() {
  return (
    <div className="notice-page">
      <p className="eyebrow">Page not found</p>
      <h1>That page isn&apos;t here.</h1>
      <p>It may have moved, or the event may have ended.</p>
      <Link href="/" className="btn btn-primary">See what&apos;s on this week</Link>
      <p className="notice-page__aside">
        Or <Link href="/events">browse the calendar</Link>.
      </p>
    </div>
  );
}
