import type { Metadata } from "next";
import { Suspense } from "react";
import { hasEnded } from "@/lib/events/upcoming";
import { isInWeekendWindow, resolveUpcomingWeekend } from "@/lib/events/weekend";
import { buildEventListJsonLd, jsonLdScript } from "@/lib/seo/event-jsonld";
import { createFirestoreEventRepository } from "@/lib/server/event-query/firestore-event-repository";
import { loadUpcomingEvents } from "@/lib/server/event-query/upcoming-events";

// Render per request. A build-time copy showed the weekend it was built in
// until the browser re-rendered it, which also failed hydration on every load.
export const dynamic = "force-dynamic";

const description = "Everything on around Westfield and nearby towns this weekend, Friday through Sunday.";

export const metadata: Metadata = {
  title: "This weekend",
  description,
  alternates: { canonical: "/weekend" },
  // Metadata merges shallowly, so the site-wide Open Graph fields are repeated.
  openGraph: {
    title: "This weekend around Westfield",
    description,
    url: "/weekend",
    siteName: "Westfield Buzz",
    locale: "en_US",
    type: "website",
  },
};

/** The page itself loads in the browser, so crawlers get the weekend's events from here. */
async function WeekendJsonLd() {
  let jsonLd: string;
  try {
    const now = new Date();
    const events = (await loadUpcomingEvents(createFirestoreEventRepository(), now, 10))
      .map((event) => ({ event, dates: { date: new Date(event.date), endDate: event.endDate ? new Date(event.endDate) : null } }))
      .filter(({ dates }) => !hasEnded(dates, now));
    const weekend = resolveUpcomingWeekend(now, events.map(({ dates }) => dates));
    const listed = events.filter(({ dates }) => isInWeekendWindow(dates.date, weekend)).map(({ event }) => event);
    jsonLd = jsonLdScript(buildEventListJsonLd("This weekend around Westfield", "/weekend", listed));
  } catch {
    // Admin credentials are absent in local dev; the page still renders.
    return null;
  }
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />;
}

export default function WeekendLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense fallback={null}><WeekendJsonLd /></Suspense>
      {children}
    </>
  );
}
