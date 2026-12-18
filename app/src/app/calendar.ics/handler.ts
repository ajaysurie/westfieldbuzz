import { MAX_LIMIT, queryPublicEvents, type PublicEventsDeps } from "@/app/api/events/handler";
import { calendarFeedResponse } from "@/lib/events/ical";

/**
 * GET /calendar.ics — subscribable iCalendar feed of upcoming events. Takes
 * the same town, category, from, to, and limit params as /api/events.
 */
export async function handleCalendarFeed(request: Request, deps: PublicEventsDeps): Promise<Response> {
  const url = new URL(request.url);
  const result = await queryPublicEvents(url, deps, MAX_LIMIT);
  if (!result.ok) return result.response;

  const scope = [url.searchParams.get("category"), url.searchParams.get("town")].filter(Boolean).join(" in ");
  return calendarFeedResponse(result.events, {
    name: scope ? `Westfield Buzz: ${scope}` : "Westfield Buzz",
    filename: "westfield-buzz.ics",
    generatedAt: deps.now,
  });
}
