import type { Metadata } from "next";
import EventDetailClient from "./EventDetailClient";
import { getPublishedEventById } from "@/lib/server/event-query/firestore-event-repository";
import { buildEventJsonLd, jsonLdScript } from "@/lib/seo/event-jsonld";
import { clipAtWord, townSuffix } from "@/lib/events/display-text";

type Props = { params: Promise<{ id: string }> };

function eventWhen(dateIso: string): string {
  const date = new Date(dateIso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = decodeURIComponent((await params).id);
  try {
    const event = await getPublishedEventById(id);
    if (!event) {
      return { title: "Event not available", robots: { index: false } };
    }
    const when = eventWhen(event.date);
    const place = [event.location, townSuffix(event.location, event.town)].filter(Boolean).join(", ");
    const description = event.description
      ? clipAtWord(event.description, 180)
      : `${when} · ${place || "Around Westfield"}`;
    return {
      title: event.title,
      description,
      alternates: { canonical: `/events/${encodeURIComponent(id)}` },
      openGraph: {
        title: event.title,
        description,
        type: "website",
      },
    };
  } catch {
    // Admin credentials are absent in local dev; fall back to site metadata.
    return {};
  }
}

export default async function EventDetailPage({ params }: Props) {
  const { id } = await params;
  const eventId = decodeURIComponent(id);
  let jsonLd: string | null = null;
  try {
    const event = await getPublishedEventById(eventId);
    if (event) jsonLd = jsonLdScript(buildEventJsonLd(event));
  } catch {
    // Admin credentials are absent in local dev; the client still renders.
  }
  return (
    <>
      {jsonLd ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd }}
        />
      ) : null}
      <EventDetailClient id={eventId} />
    </>
  );
}
