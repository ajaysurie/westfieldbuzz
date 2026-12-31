import { easternMidnight, easternMidnightAfter } from "@/lib/events/eastern-day";
import { DEFAULT_SEARCH_HORIZON_DAYS, type EventRepository, type SearchableEvent } from "@/lib/search/event-retrieval";

// Over 1,100 events sit in the 90-day window across town and library feeds;
// the cap only guards runaway reads.
export const FETCH_LIMIT = 3000;

/** Published events from today through `days` days out, by Eastern days. */
export function loadUpcomingEvents(
  repository: EventRepository,
  now: Date,
  days = DEFAULT_SEARCH_HORIZON_DAYS,
): Promise<SearchableEvent[]> {
  return repository.listPublishedEvents({
    from: easternMidnight(now),
    to: new Date(easternMidnightAfter(now, days + 1).getTime() - 1),
    limit: FETCH_LIMIT,
  });
}
