import type { Metadata } from "next";
import { getPublicEvents } from "@/lib/firestore";
import { hasEnded } from "@/lib/events/upcoming";
import { easternMidnight, easternMidnightAfter } from "@/lib/events/eastern-day";
import HomeContent from "./HomeContent";
import type { SerializedHomeEvent } from "./HomeContent";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

/** Today through fourteen days out, by Eastern days, so next weekend is always loaded. */
function homeWindow(now = new Date()) {
  const from = easternMidnight(now);
  const to = new Date(easternMidnightAfter(now, 15).getTime() - 1);
  return { from, to };
}

export default async function Home() {
  const now = new Date();
  const range = homeWindow(now);
  const events = (await getPublicEvents({ ...range, limit: 200 })).filter((event) => !hasEnded({
    date: event.date.toDate(),
    endDate: event.endDate?.toDate() ?? null,
  }, now));
  const initialEvents: SerializedHomeEvent[] = events.map((event) => ({
    id: event.id,
    title: event.title,
    description: event.description,
    location: event.location,
    town: event.town,
    category: event.category,
    interestedCount: event.interestedCount,
    createdBy: event.createdBy,
    imageUrl: event.imageUrl,
    isFree: event.isFree ?? null,
    costAmount: event.costAmount ?? null,
    minAge: event.minAge ?? null,
    maxAge: event.maxAge ?? null,
    sourceUrl: event.sourceUrl,
    status: event.status,
    availability: event.availability,
    publicationStatus: event.publicationStatus,
    freshnessStatus: event.freshnessStatus,
    date: event.date.toDate().toISOString(),
    endDate: event.endDate?.toDate().toISOString() ?? null,
    createdAt: event.createdAt.toDate().toISOString(),
    ...(event.lastVerifiedAt
      ? { lastVerifiedAt: event.lastVerifiedAt.toDate().toISOString() }
      : {}),
  }));
  // Formatted here in Eastern time, once: the server runs in UTC, so a
  // label from a server-local midnight read as yesterday until 7 PM Eastern
  // and failed hydration in the browser.
  const weekLabel = now.toLocaleDateString("en-US", {
    timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric",
  });
  const easternKey = (date: Date) => new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
  const weatherRange = { startKey: easternKey(now), endKey: easternKey(new Date(now.getTime() + 6 * 86_400_000)) };
  return <HomeContent initialEvents={initialEvents} weekLabel={weekLabel} weatherRange={weatherRange} nowIso={now.toISOString()} />;
}
