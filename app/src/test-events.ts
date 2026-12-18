import type { SearchableEvent } from "@/lib/search/event-retrieval";

/** Friday, December 18, 2026, 9 AM Eastern. */
export const TEST_NOW = new Date("2026-12-18T14:00:00Z");

/** A published event the next evening with every optional fact unknown, as ingestion writes them. */
export function publishedEvent(overrides: Partial<SearchableEvent> = {}): SearchableEvent {
  return {
    id: "evt-1", title: "Winter Concert", description: "", date: "2026-12-20T00:00:00.000Z", endDate: null,
    location: "Town Hall", town: "Westfield", category: "Community", status: "scheduled", availability: "unknown",
    publicationStatus: "published", freshnessStatus: "current", sourceUrl: "https://example.com", sourceId: "curator",
    lastVerifiedAt: "2026-12-18T10:00:00Z", tags: [], minAge: null, maxAge: null, costAmount: null, isFree: null,
    environment: null, registration: null, accessibility: [], driveMinutes: null, factEvidence: {},
    ...overrides,
  };
}
