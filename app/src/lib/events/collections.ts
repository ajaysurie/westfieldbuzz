import type { SearchableEvent } from "@/lib/search/event-retrieval";
import { SITE_ORIGIN } from "@/lib/site";
import { isConfirmedFree, isConfirmedIndoor } from "./confirmed-facts";
import { dedupeDayEvents, isRestrictedEvent } from "./feed-order";
import { hasEnded } from "./upcoming";

export type CollectionSlug = "kids-activities" | "free-events" | "date-night" | "rainy-day";

/**
 * The themed slices of the calendar. Each entry is a landing page at /<slug>,
 * a calendar feed at /calendars/<slug>.ics, and a sitemap entry. All three
 * read this list and selectCollectionEvents, so they cannot disagree.
 */
export interface EventCollection {
  slug: CollectionSlug;
  /** Short name for links and the calendar's title in a calendar app. */
  name: string;
  heading: string;
  metaTitle: string;
  description: string;
  /** What gets an event onto this list, in words a reader can check. */
  rule: string;
  /** Header illustration, when the shared street scene would contradict the list. */
  art?: string;
  matches: (event: SearchableEvent) => boolean;
}

const EASTERN_HOUR = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "2-digit",
  hourCycle: "h23",
});

const DATE_NIGHT_CATEGORIES: readonly string[] = ["Music", "Food & Drink", "Entertainment", "Arts & Culture"];
const FOR_CHILDREN = /\b(?:kids?|child(?:ren)?|famil(?:y|ies)|toddlers?|tots?|teens?|tweens?|grades?|story ?time|pajamas|mini camp|students?)\b/i;
// Evening shows made for children whose titles never say so.
const CHILDRENS_SHOW = /\b(?:disney|pixar|polar express|santa)\b/i;

function isDateNight(event: SearchableEvent): boolean {
  return DATE_NIGHT_CATEGORIES.includes(event.category)
    && Number(EASTERN_HOUR.format(new Date(event.date))) >= 17
    && !FOR_CHILDREN.test(event.title)
    && !CHILDRENS_SHOW.test(event.title)
    && (event.maxAge == null || event.maxAge >= 21);
}

const COLLECTIONS: Record<CollectionSlug, EventCollection> = {
  "kids-activities": {
    slug: "kids-activities",
    name: "Kids & family",
    heading: "Kids activities",
    metaTitle: "Kids activities in Westfield, NJ and nearby",
    description: "Storytimes, crafts, shows, and family events coming up in Westfield, Scotch Plains, Cranford, Summit, and nearby NJ towns.",
    rule: "Events listed for kids or families. Check the listing for ages.",
    matches: (event) => event.category === "Family & Kids",
  },
  "free-events": {
    slug: "free-events",
    name: "Free events",
    heading: "Free events",
    metaTitle: "Free events in Westfield, NJ and nearby",
    description: "Free things to do in Westfield, Cranford, Summit, Rahway, and nearby NJ towns. Only events whose listing says they're free.",
    rule: "Only events whose listing says they're free. If a listing doesn't mention cost, it isn't here.",
    matches: isConfirmedFree,
  },
  "date-night": {
    slug: "date-night",
    name: "Date night",
    heading: "Date night",
    metaTitle: "Date night ideas near Westfield, NJ",
    description: "Live music, theater, comedy, food, and art after 5 PM in Westfield, Garwood, Cranford, Rahway, Summit, and nearby NJ towns.",
    rule: "Music, shows, food, and art starting at 5 PM or later. Kids' events are left out.",
    matches: isDateNight,
  },
  "rainy-day": {
    slug: "rainy-day",
    name: "Rainy day",
    heading: "Rainy day plans",
    metaTitle: "Rainy day activities near Westfield, NJ",
    description: "Indoor things to do in Westfield, Cranford, Summit, Rahway, and nearby NJ towns. Only events with a confirmed indoor spot.",
    rule: "Only events confirmed indoors, like a theater or a library meeting room. If we can't tell, it isn't here.",
    art: "/header-rainy-day.webp",
    matches: isConfirmedIndoor,
  },
};

export const EVENT_COLLECTIONS: readonly EventCollection[] = Object.values(COLLECTIONS);

export function collectionBySlug(slug: CollectionSlug): EventCollection {
  return COLLECTIONS[slug];
}

export function collectionFeedPath(collection: EventCollection): string {
  return `/calendars/${collection.slug}.ics`;
}

/** Subscribe links for a feed path: one for Apple and Outlook, one for Google. */
export function subscribeLinks(feedPath: string): { webcal: string; google: string; https: string } {
  const https = `${SITE_ORIGIN}${feedPath}`;
  const webcal = https.replace(/^https:/, "webcal:");
  return { https, webcal, google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}` };
}

/** The collection's events someone can still go to, soonest first, without duplicates. */
export function selectCollectionEvents(
  collection: EventCollection,
  events: SearchableEvent[],
  now: Date,
): SearchableEvent[] {
  return dedupeDayEvents(
    events
      .filter((event) =>
        event.freshnessStatus === "current"
        && !isRestrictedEvent(event)
        && !hasEnded({ date: new Date(event.date), endDate: event.endDate ? new Date(event.endDate) : null }, now)
        && collection.matches(event))
      .sort((a, b) => a.date.localeCompare(b.date)),
  );
}
