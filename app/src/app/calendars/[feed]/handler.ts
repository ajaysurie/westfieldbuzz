import { EVENT_COLLECTIONS, selectCollectionEvents } from "@/lib/events/collections";
import { calendarFeedResponse } from "@/lib/events/ical";
import type { EventRepository, SearchableEvent } from "@/lib/search/event-retrieval";
import { loadUpcomingEvents } from "@/lib/server/event-query/upcoming-events";

/** GET /calendars/<slug>.ics: the events on the /<slug> page, as a calendar feed. */
export async function handleCollectionFeed(
  feed: string,
  deps: { repository: EventRepository; now?: Date },
): Promise<Response> {
  const collection = EVENT_COLLECTIONS.find(({ slug }) => feed === `${slug}.ics`);
  if (!collection) return new Response("No calendar here.", { status: 404 });

  const now = deps.now ?? new Date();
  let events: SearchableEvent[];
  try {
    events = await loadUpcomingEvents(deps.repository, now);
  } catch {
    // Calendar apps keep their last copy on an error; an empty feed would wipe it.
    return new Response("Events are temporarily unavailable. Try again shortly.", { status: 503 });
  }
  return calendarFeedResponse(selectCollectionEvents(collection, events, now), {
    name: `Westfield Buzz: ${collection.name}`,
    filename: `westfield-buzz-${feed}`,
    generatedAt: now,
  });
}
