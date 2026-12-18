import type { SearchableEvent } from "@/lib/search/event-retrieval";
import { SITE_ORIGIN } from "@/lib/site";

/**
 * schema.org Event JSON-LD for a published event. Kept as a pure builder so
 * crawlers and agents get the same structured facts the page renders.
 */
export interface EventJsonLd {
  "@context": "https://schema.org";
  "@type": "Event";
  name: string;
  description?: string;
  startDate: string;
  endDate?: string;
  eventStatus: string;
  eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode";
  url: string;
  location: {
    "@type": "Place";
    name: string;
    address: {
      "@type": "PostalAddress";
      streetAddress?: string;
      addressLocality: string;
      addressRegion: "NJ";
    };
  };
  image?: string;
  isAccessibleForFree?: boolean;
  offers?: { "@type": "Offer"; price: number; priceCurrency: "USD"; url?: string };
  typicalAgeRange?: string;
}

const STATUS_TO_SCHEMA: Record<SearchableEvent["status"], string> = {
  scheduled: "https://schema.org/EventScheduled",
  cancelled: "https://schema.org/EventCancelled",
  postponed: "https://schema.org/EventPostponed",
  rescheduled: "https://schema.org/EventRescheduled",
  // schema.org has no weather-contingent status; keep it scheduled and let the
  // human-readable page carry the nuance.
  "weather-dependent": "https://schema.org/EventScheduled",
};

export function eventPageUrl(id: string, siteOrigin = SITE_ORIGIN): string {
  return `${siteOrigin}/events/${encodeURIComponent(id)}`;
}

type JsonLdEvent = Pick<
    SearchableEvent,
    "id" | "title" | "description" | "date" | "endDate" | "location" | "town" | "status" | "sourceUrl" | "imageUrl"
  > & Partial<Pick<SearchableEvent, "isFree" | "costAmount" | "minAge" | "maxAge">>;

export function buildEventJsonLd(
  event: JsonLdEvent,
  siteOrigin = SITE_ORIGIN,
): EventJsonLd {
  const locationName = event.location?.trim() || event.town?.trim() || "Westfield area";
  const jsonLd: EventJsonLd = {
    "@context": "https://schema.org",
    "@type": "Event",
    name: event.title,
    startDate: event.date,
    eventStatus: STATUS_TO_SCHEMA[event.status] ?? STATUS_TO_SCHEMA.scheduled,
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    url: eventPageUrl(event.id, siteOrigin),
    location: {
      "@type": "Place",
      name: locationName,
      address: {
        "@type": "PostalAddress",
        addressLocality: event.town?.trim() || "Westfield",
        addressRegion: "NJ",
      },
    },
  };
  const description = event.description?.trim();
  if (description) jsonLd.description = description.slice(0, 500);
  if (event.endDate) jsonLd.endDate = event.endDate;
  if (event.imageUrl) jsonLd.image = event.imageUrl;
  if (event.isFree != null) jsonLd.isAccessibleForFree = event.isFree;
  const price = event.isFree ? 0 : event.costAmount;
  if (price != null) {
    jsonLd.offers = { "@type": "Offer", price, priceCurrency: "USD", ...(event.sourceUrl ? { url: event.sourceUrl } : {}) };
  }
  if (event.minAge != null || event.maxAge != null) {
    jsonLd.typicalAgeRange = `${event.minAge ?? 0}-${event.maxAge ?? ""}`;
  }
  return jsonLd;
}

/** schema.org ItemList for a page that lists events, each with the facts its own page publishes. */
export function buildEventListJsonLd(name: string, path: string, events: JsonLdEvent[]) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    url: `${SITE_ORIGIN}${path}`,
    numberOfItems: events.length,
    itemListElement: events.map((event, index) => ({
      "@type": "ListItem",
      position: index + 1,
      item: buildEventJsonLd(event),
    })),
  };
}

/** Serialized for a script tag. Listing text comes from outside sources, so "<" is escaped. */
export function jsonLdScript(data: object): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
