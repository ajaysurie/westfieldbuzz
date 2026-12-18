import { isRestrictedEvent, dedupeDayEvents } from "@/lib/events/feed-order";
import { hasEnded } from "@/lib/events/upcoming";
import type { EventRepository, SearchableEvent } from "@/lib/search/event-retrieval";
import { eventPageUrl } from "@/lib/seo/event-jsonld";
import { loadUpcomingEvents } from "@/lib/server/event-query/upcoming-events";
import type { VenueKit, VenueKitBatch } from "@/lib/venue-kits";
import { venueForEvent, type Venue } from "./venues";

/**
 * Share kits for venues with events coming up. This module only writes text.
 * Nothing here or anywhere else in the app sends it: a person reads each note
 * and sends it from their own account.
 */

export const KIT_WINDOW_DAYS = 14;
const EVENTS_PER_POST = 3;

type Channel = "instagram" | "facebook" | "outreach";

function shareUrl(event: SearchableEvent, venue: Venue, channel: Channel): string {
  const url = new URL(eventPageUrl(event.id));
  url.searchParams.set("utm_source", channel);
  url.searchParams.set("utm_medium", channel === "outreach" ? "referral" : "social");
  url.searchParams.set("utm_campaign", "venue-share");
  url.searchParams.set("utm_content", venue.id);
  return url.toString();
}

const DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" });
const TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

function when(event: SearchableEvent): string {
  const date = new Date(event.date);
  const time = TIME.format(date);
  // Sources publish a date with no time as midnight.
  return time === "12:00 AM" ? DAY.format(date) : `${DAY.format(date)} at ${time}`;
}

function buildKit(venue: Venue, events: SearchableEvent[]): VenueKit {
  const [first] = events;
  // A run of the same show takes one line, so a post can name three different things.
  const featured = events
    .filter((event, index) => events.findIndex(({ title }) => title === event.title) === index)
    .slice(0, EVENTS_PER_POST);
  const intro = events.length === 1 ? `Coming up at ${venue.name}:` : `Coming up at ${venue.name} in the next two weeks:`;
  const listed = events.length === 1
    ? `We have ${first.title} (${when(first)}) listed:`
    : `We have ${events.length} of your events listed over the next two weeks, starting with ${first.title} (${when(first)}):`;
  return {
    venue: { id: venue.id, name: venue.name, town: venue.town, website: venue.website },
    contact: venue.contact.instagram || venue.contact.email
      ? { status: "on-file", ...venue.contact }
      : { status: "missing" },
    approval: "needs-approval",
    eventCount: events.length,
    events: featured.map((event) => ({ id: event.id, title: event.title, when: when(event) })),
    shareUrl: shareUrl(first, venue, "instagram"),
    instagramText: [
      intro,
      "",
      ...featured.map((event) => `${event.title}, ${when(event)}`),
      "",
      "Details on westfieldbuzz.com",
    ].join("\n"),
    facebookText: [
      intro,
      ...featured.flatMap((event) => ["", `${event.title}, ${when(event)}`, shareUrl(event, venue, "facebook")]),
    ].join("\n"),
    note: {
      subject: "Your events on Westfield Buzz",
      body: [
        `Hi ${venue.name} team,`,
        "",
        `I'm Ajay, a Westfield dad. I run Westfield Buzz, a free guide to local events. ${listed}`,
        shareUrl(first, venue, "outreach"),
        "",
        "I wrote a short post you can use for Instagram or Facebook if you'd like to share it. Happy to send it across. And if we got anything wrong, tell me and I'll fix it.",
        "",
        "Best,",
        "Ajay",
      ].join("\n"),
    },
  };
}

export async function buildVenueKits(deps: { repository: EventRepository; now?: Date }): Promise<VenueKitBatch> {
  const now = deps.now ?? new Date();
  const upcoming = (await loadUpcomingEvents(deps.repository, now, KIT_WINDOW_DAYS)).filter((event) =>
    event.freshnessStatus === "current"
    && !isRestrictedEvent(event)
    && !hasEnded({ date: new Date(event.date), endDate: event.endDate ? new Date(event.endDate) : null }, now));

  const byVenue = new Map<string, { venue: Venue; events: SearchableEvent[] }>();
  const unmatched: VenueKitBatch["unmatched"] = [];
  for (const event of dedupeDayEvents(upcoming)) {
    const venue = venueForEvent(event);
    if (!venue) {
      unmatched.push({ id: event.id, title: event.title, location: event.location });
      continue;
    }
    const entry = byVenue.get(venue.id) ?? { venue, events: [] };
    entry.events.push(event);
    byVenue.set(venue.id, entry);
  }

  const kits = [...byVenue.values()]
    .map(({ venue, events }) => buildKit(venue, events))
    .sort((a, b) =>
      Number(a.contact.status === "missing") - Number(b.contact.status === "missing")
      || b.eventCount - a.eventCount
      || a.venue.name.localeCompare(b.venue.name));
  return { generatedAt: now.toISOString(), windowDays: KIT_WINDOW_DAYS, kits, unmatched };
}
