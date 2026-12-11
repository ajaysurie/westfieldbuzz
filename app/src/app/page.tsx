import type { Metadata } from "next";
import { getPublicEvents } from "@/lib/firestore";
import { hasEnded } from "@/lib/events/upcoming";
import HomeContent from "./HomeContent";
import type { SerializedHomeEvent } from "./HomeContent";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

function homeWindow(now = new Date()) {
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 8);
  to.setHours(23, 59, 59, 999);
  return { from, to };
}

export default async function Home() {
  const now = new Date();
  const range = homeWindow(now);
  const events = (await getPublicEvents({ ...range, limit: 80 })).filter((event) => !hasEnded({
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
  return <HomeContent initialEvents={initialEvents} />;
}
