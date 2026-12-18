import type { MetadataRoute } from "next";
import { createFirestoreEventRepository } from "@/lib/server/event-query/firestore-event-repository";
import { EVENT_COLLECTIONS } from "@/lib/events/collections";
import { eventPageUrl } from "@/lib/seo/event-jsonld";
import { DEFAULT_SEARCH_HORIZON_DAYS } from "@/lib/search/event-retrieval";
import { SITE_ORIGIN } from "@/lib/site";

// Without this the sitemap is built once per deploy and misses every event added since.
export const revalidate = 3600;

const BASE_URL = SITE_ORIGIN;

const STATIC_ROUTES: MetadataRoute.Sitemap = [
  { url: BASE_URL, lastModified: new Date(), changeFrequency: "weekly", priority: 1 },
  { url: `${BASE_URL}/weekend`, lastModified: new Date(), changeFrequency: "daily", priority: 0.9 },
  { url: `${BASE_URL}/events`, lastModified: new Date(), changeFrequency: "daily", priority: 0.9 },
  ...EVENT_COLLECTIONS.map(({ slug }) => ({
    url: `${BASE_URL}/${slug}`, lastModified: new Date(), changeFrequency: "daily" as const, priority: 0.9,
  })),
  { url: `${BASE_URL}/calendars`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.6 },
  { url: `${BASE_URL}/search`, lastModified: new Date(), changeFrequency: "daily", priority: 0.8 },
  { url: `${BASE_URL}/subscribe`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
  { url: `${BASE_URL}/sources`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.4 },
  { url: `${BASE_URL}/agents`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.4 },
  { url: `${BASE_URL}/feedback`, lastModified: new Date(), changeFrequency: "yearly", priority: 0.3 },
  { url: `${BASE_URL}/login`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.3 },
  { url: `${BASE_URL}/privacy`, lastModified: new Date(), changeFrequency: "yearly", priority: 0.2 },
  { url: `${BASE_URL}/data-deletion`, lastModified: new Date(), changeFrequency: "yearly", priority: 0.2 },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  try {
    const repository = createFirestoreEventRepository();
    const now = new Date();
    const horizon = new Date(now);
    horizon.setUTCDate(horizon.getUTCDate() + DEFAULT_SEARCH_HORIZON_DAYS);
    const events = await repository.listPublishedEvents({ from: now, to: horizon, limit: 1000 });
    const eventEntries: MetadataRoute.Sitemap = events.map((event) => ({
      url: eventPageUrl(event.id, BASE_URL),
      lastModified: new Date(event.lastVerifiedAt),
      changeFrequency: "daily",
      priority: 0.7,
    }));
    return [...STATIC_ROUTES, ...eventEntries];
  } catch {
    // Admin credentials are absent in local dev; crawlers still get the static routes.
    return STATIC_ROUTES;
  }
}
