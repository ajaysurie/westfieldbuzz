"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function Error({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="notice-page">
      <p className="eyebrow">Something went wrong</p>
      <h1>This page didn&apos;t load.</h1>
      <p>It may be a brief hiccup. Try again in a moment.</p>
      <button type="button" className="btn btn-primary" onClick={() => retry()}>Try again</button>
      <p className="notice-page__aside">
        Or <Link href="/">see what&apos;s on this week</Link>.
      </p>
    </div>
  );
}
