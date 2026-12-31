import { normalizeWhitespace } from "@/lib/events/normalize";
import type { SearchableEvent } from "@/lib/search/event-retrieval";
import { EVENT_SOURCES } from "@/lib/server/ingestion/source-registry";

/** Ways to reach a venue. Empty means we have none; never fill one in by guessing. */
export interface VenueContact {
  instagram?: string;
  email?: string;
}

export interface Venue {
  id: string;
  name: string;
  town: string;
  website: string | null;
  contact: VenueContact;
}

/**
 * Contacts someone has checked by hand, keyed by the venue id shown on
 * /admin/venues. Instagram handles for venues we read on Instagram come from
 * the source registry and do not need repeating here.
 */
const CHECKED_CONTACTS: Record<string, VenueContact> = {};

/**
 * Sources run by the venue itself, with the other names its rooms go by.
 * Town calendars, web search, and curators list other people's events, so they
 * are absent and their events are matched by location.
 */
const VENUE_SOURCES: Record<string, string[]> = {
  "wml-libcal": [],
  "summit-libcal": ["Summit Public Library"],
  "fanwood-library-rss": ["Fanwood Library"],
  "cranford-library-rss": ["Cranford Library"],
  "millburn-libcal": ["Millburn Library", "Millburn Public Library"],
  "berkeley-heights-libcal": ["Berkeley Heights Library"],
  "chatham-library-ical": ["Chatham Library"],
  "scotch-plains-library-rss": ["Scotch Plains Library"],
  "reeves-reed-jsonld": [],
  "sopac-jsonld-index": ["SOPAC"],
  "ucpac-tribe": ["UCPAC", "UCPAC Main Stage", "Hamilton Stage", "Hamilton Stage at UCPAC"],
  "comedy-cove-llm-search": [],
  "crossroads-eventbrite": [],
  "paper-mill-llm": [],
  "stage-house-instagram": [],
  "bull-n-bear-events": [],
  "wet-ticket-llm-search": [],
  "felina-summit-llm-search": ["Felina"],
  "deutscher-club-instagram": [],
  "tomasello-cranford-instagram": ["Tomasello Winery"],
  "james-ward-instagram": ["James Ward Mansion"],
  "fire-me-up-instagram": [],
  "ymca-westfield-llm": [],
  "fsp-ymca-ical": [],
  "jcc-central-nj-llm": [],
  "cdc-theatre-llm": [],
  "wcp-theatre-llm": [],
  "vivid-stage-llm": [],
  "vacnj-tribe": [],
  "kean-stage-llm": [],
  "watchung-arts-llm": [],
  "summit-playhouse-llm": ["Summit Playhouse"],
  "liberty-hall-tribe": ["Liberty Hall"],
  "shady-rest-ical": ["Shady Rest"],
  "steeple-concerts-llm": [],
};

function nameKey(value: string): string {
  return normalizeWhitespace(value.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " "));
}

function venueId(name: string): string {
  return nameKey(name).replace(/ /g, "-");
}

function instagramHandle(url: string): string | undefined {
  return /^https:\/\/www\.instagram\.com\/([\w.]+)\/?$/.exec(url)?.[1];
}

const bySource = new Map<string, Venue>();
const byName = new Map<string, Venue>();
for (const source of EVENT_SOURCES) {
  const aliases = VENUE_SOURCES[source.id];
  if (!aliases) continue;
  const id = venueId(source.name);
  const instagram = source.type === "instagram-profile" ? instagramHandle(source.url) : undefined;
  const venue: Venue = {
    id,
    name: source.name,
    town: source.town,
    website: source.publicUrl ?? source.url,
    contact: { ...(instagram ? { instagram } : {}), ...CHECKED_CONTACTS[id] },
  };
  bySource.set(source.id, venue);
  for (const name of [source.name, ...aliases]) byName.set(nameKey(name), venue);
}

/** Street addresses, districts, rooms, and placeholders do not name a venue. */
const NOT_A_VENUE = /^(?:\d|downtown\b|(?:township|borough|town|city) of\b|online\b|virtual\b|zoom\b|various\b|multiple\b|tb[ad]\b|.*\broom$)/i;

/** The venue hosting an event, or null when the listing does not say clearly enough. */
export function venueForEvent(event: Pick<SearchableEvent, "location" | "town" | "sourceId">): Venue | null {
  const name = normalizeWhitespace(event.location.split(",")[0]);
  const known = byName.get(nameKey(name)) ?? bySource.get(event.sourceId);
  if (known) return known;
  if (!name || NOT_A_VENUE.test(name) || nameKey(name) === nameKey(event.town)) return null;
  const id = venueId(name);
  return { id, name, town: event.town, website: null, contact: CHECKED_CONTACTS[id] ?? {} };
}
