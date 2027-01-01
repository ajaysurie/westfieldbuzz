import { normalizeWhitespace } from "../../events/normalize";
import { EVENT_CATEGORIES, type EventCategory } from "../../events/types";
import { startsAtEasternMidnight } from "../../events/upcoming";
import { easternDateKey } from "../../events/weekend";
import { mentionsCategory } from "../../search/event-intent";
import { isVirtualOnlyEvent } from "./library-filters";
import { resolveLocalTown } from "./location-guard";
import { EVENT_SOURCES, mapCategory } from "./source-registry";
import { parseSourceDateTime } from "./time";
import type { EventSourcePolicy, SourceObservation } from "./types";

/**
 * Parsers for public listings that carry structured dates in a page rather
 * than in a feed: Patch town calendars, two Joomla library calendars, and the
 * RunSignUp race search.
 */

interface ListingWindow {
  from: Date;
  to: Date;
  fromLocalDate: string;
  toLocalDate: string;
}

interface ParsedListing {
  events: SourceObservation[];
  errors: string[];
  warnings: string[];
  layoutValid: boolean;
  /** The page listed only part of what it has, so absence proves nothing. */
  incomplete?: boolean;
}

type UnknownRecord = Record<string, unknown>;

const MAX_DESCRIPTION_CHARS = 600;

function record(value: unknown): UnknownRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as UnknownRecord : {};
}

function string(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function inWindow(start: Date, window: ListingWindow): boolean {
  return start >= window.from && start <= window.to;
}

/** A library or Westfield Area YMCA event we already get first-hand, often under another title. */
function isReadFromItsOwnSite(title: string, location: string, town: string): boolean {
  if (/\bymca\b/i.test(`${title} ${location}`)) return town === "Westfield" || town === "Cranford";
  return /\b(?:public|memorial) library\b/i.test(location) &&
    EVENT_SOURCES.some((source) => source.group === "core-libraries" && source.town === town);
}

export type CleanText = (html: string) => string;

/**
 * Patch embeds its calendar as JSON in the page. Posts are shared across
 * neighboring Patch sites and include paid ones from well outside the area, so
 * an event is kept only when its own address names a local town.
 */
export function parsePatchCalendar(
  source: EventSourcePolicy,
  html: string,
  window: ListingWindow,
  clean: CleanText
): ParsedListing {
  const failed: ParsedListing = { events: [], errors: [], warnings: [], layoutValid: false };
  const json = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!json) return failed;
  let listing: UnknownRecord;
  try {
    const page = record(record(record(JSON.parse(json)).props).pageProps);
    listing = record(record(page.mainContent).nativeEvents);
  } catch {
    return failed;
  }
  if (!listing.events || typeof listing.events !== "object") return failed;

  const events: SourceObservation[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const raw of Object.values(listing.events).flat()) {
    const item = record(raw);
    const title = clean(string(item.title));
    const body = clean(string(item.body) || string(item.summary));
    const start = patchStart(string(item.displayDate), body, source.timezone);
    if (!title || Number.isNaN(start.getTime())) {
      errors.push(`Patch event without a title or date: ${title || string(item.id) || "unknown"}`);
      continue;
    }
    if (!inWindow(start, window)) continue;
    const address = record(item.address);
    const location = normalizeWhitespace(
      [address.name, address.streetAddress, address.city].map(string).filter(Boolean).join(", ")
    );
    if (isVirtualOnlyEvent({ title, location })) continue;
    const town = resolveLocalTown(location);
    if (!town) {
      warnings.push(`Skipped Patch post outside the area or without a town: ${title}`);
      continue;
    }
    if (isReadFromItsOwnSite(title, location, town)) continue;
    const path = string(item.canonicalUrl) || string(item.itemAlias);
    events.push({
      title,
      description: body.slice(0, MAX_DESCRIPTION_CHARS),
      date: start,
      endDate: null,
      location,
      town,
      category: categoryOf(title, location),
      status: "scheduled",
      availability: "unknown",
      sourceId: source.id,
      sourceEventId: `patch:${string(item.id) || path}`,
      sourceUrl: path ? new URL(path, "https://patch.com").toString() : source.url,
    });
  }
  return { events, errors, warnings, layoutValid: true, incomplete: listing.hasMore === true };
}

/** Joomla JEvents "latest events" list: one dated line per event. */
export function parseJEventsList(
  source: EventSourcePolicy,
  html: string,
  window: ListingWindow,
  clean: CleanText
): ParsedListing {
  const events: SourceObservation[] = [];
  const errors: string[] = [];
  const rows = html.matchAll(
    /mod_events_latest_date">\s*\w{3} (\w{3} \d{1,2}, \d{4})(?:\s*@\s*(\d{1,2}):(\d{2})\s*([AP]M))?[^<]*<\/span>[\s\S]*?<a\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi
  );
  for (const [, day, hour, minute, meridiem, href, rawTitle] of rows) {
    const title = clean(rawTitle);
    const start = parseSourceDateTime(
      `${isoDay(day)} ${hour ? to24Hour(hour, minute, meridiem) : "00:00"}:00`,
      source.timezone
    );
    if (!title || Number.isNaN(start.getTime())) {
      errors.push(`Invalid date for ${title || "untitled event"}: ${day}`);
      continue;
    }
    if (!inWindow(start, window) || isVirtualOnlyEvent({ title, location: "" })) continue;
    events.push(libraryObservation(source, { title, start, end: null, href }));
  }
  return { events, errors, warnings: [], layoutValid: /mod_events_latest/.test(html) };
}

/** Joomla Events Booking month grid: each link's tooltip holds the exact times. */
export function parseEventsBookingMonth(
  source: EventSourcePolicy,
  html: string,
  window: ListingWindow,
  clean: CleanText
): ParsedListing {
  const events: SourceObservation[] = [];
  const errors: string[] = [];
  for (const [, href, tooltip] of html.matchAll(/<a class="eb_event_link[^"]*"\s+href="([^"]+)"\s+title="([^"]*)"/gi)) {
    // The tooltip is HTML inside an attribute, so the first pass only unescapes it.
    const cells = clean(clean(tooltip));
    const title = cells.match(/^\s*Event\s+([\s\S]*?)\s+Event Date\b/)?.[1]?.trim() ?? "";
    const start = tooltipDate(cells, "Event Date", source.timezone);
    if (!title || !start) {
      errors.push(`Invalid date for ${title || href}`);
      continue;
    }
    if (!inWindow(start, window) || isVirtualOnlyEvent({ title, location: "" })) continue;
    events.push(libraryObservation(source, {
      title, start, end: tooltipDate(cells, "Event End Date", source.timezone), href,
    }));
  }
  return { events, errors, warnings: [], layoutValid: /eb-calendar/.test(html) };
}

/** RunSignUp's public race search. Lists the race once, at its first start. */
export function parseRunSignUp(
  source: EventSourcePolicy,
  payload: unknown,
  window: ListingWindow,
  clean: CleanText
): ParsedListing {
  const races = record(payload).races;
  if (!Array.isArray(races)) return { events: [], errors: [], warnings: [], layoutValid: false };
  const events: SourceObservation[] = [];
  for (const entry of races) {
    const race = record(record(entry).race);
    const title = clean(string(race.name));
    const address = record(race.address);
    const city = string(address.city);
    const location = [address.street, address.street2, city].map(string).filter(Boolean).join(", ");
    const town = resolveLocalTown(city);
    if (!title || !town || race.is_draft_race === "T" || race.is_private_race === "T") continue;
    // The search also returns fundraisers, bus tickets, and run-anywhere races.
    const starts = (Array.isArray(race.events) ? race.events : [])
      .map(record)
      .filter((event) => string(event.distance) && !/virtual/i.test(string(event.event_type)))
      .map((event) => raceStart(string(event.start_time), source.timezone))
      .filter((start): start is Date => start !== null && inWindow(start, window))
      .sort((a, b) => a.getTime() - b.getTime());
    if (!starts.length || /\bvirtual|from home\b/i.test(`${title} ${location}`)) continue;
    const start = starts[0];
    events.push({
      title,
      description: clean(string(race.description)).slice(0, MAX_DESCRIPTION_CHARS),
      date: start,
      endDate: null,
      location,
      town,
      category: "Sports & Recreation",
      status: "scheduled",
      availability: "unknown",
      sourceId: source.id,
      sourceEventId: `runsignup:${String(race.race_id)}:${start.toISOString().slice(0, 10)}`,
      sourceUrl: string(race.url) || source.url,
    });
  }
  return { events, errors: [], warnings: [], layoutValid: true };
}

/** One URL per calendar month the window touches. */
export function monthPageUrls(baseUrl: string, window: ListingWindow): string[] {
  const [fromYear, fromMonth] = window.fromLocalDate.split("-").map(Number);
  const [toYear, toMonth] = window.toLocalDate.split("-").map(Number);
  const months = (toYear - fromYear) * 12 + toMonth - fromMonth + 1;
  return Array.from({ length: months }, (_, offset) => {
    const url = new URL(baseUrl);
    url.searchParams.set("month", String(((fromMonth - 1 + offset) % 12) + 1));
    url.searchParams.set("year", String(fromYear + Math.floor((fromMonth - 1 + offset) / 12)));
    return url.toString();
  });
}

/** These listings carry no category, so the title's own words decide. */
function categoryOf(title: string, place: string): EventCategory {
  return EVENT_CATEGORIES.find((category) => mentionsCategory(category, title)) ?? mapCategory([title, place]);
}

/**
 * Patch fills in 9:00 AM when the poster gives no time. The post often states
 * the real one; when it gives one time, use it, otherwise keep only the date.
 */
function patchStart(displayDate: string, body: string, timezone: string): Date {
  const start = new Date(displayDate);
  if (Number.isNaN(start.getTime())) return start;
  const day = easternDateKey(start);
  if (start.getTime() !== parseSourceDateTime(`${day} 09:00:00`, timezone).getTime()) return start;
  const times = statedStartTimes(body);
  return parseSourceDateTime(`${day} ${times.size === 1 ? [...times][0] : "00:00"}:00`, timezone);
}

const CLOCK = "(1[0-2]|[1-9])(?::([0-5]\\d))?";
const STATED_TIME = new RegExp(
  `\\b(?:${CLOCK}\\s*(?:([ap])\\.?m\\.?)?\\s*(?:-|\u2013|\u2014|to|until)\\s*)?${CLOCK}\\s*([ap])\\.?m\\b`,
  "gi"
);

/** The start times a post states: "6-8 PM" starts at 6 PM, "11-1 PM" at 11 AM. */
function statedStartTimes(body: string): Set<string> {
  return new Set([...body.matchAll(STATED_TIME)].map(
    ([, fromHour, fromMinute, fromMeridiem, hour, minute, meridiem]) => {
      if (!fromHour) return to24Hour(hour, minute ?? "00", `${meridiem}m`);
      const end = to24Hour(hour, minute ?? "00", `${meridiem}m`);
      const sameHalf = to24Hour(fromHour, fromMinute ?? "00", `${fromMeridiem ?? meridiem}m`);
      return !fromMeridiem && sameHalf > end
        ? to24Hour(fromHour, fromMinute ?? "00", /p/i.test(meridiem) ? "am" : "pm")
        : sameHalf;
    }
  ));
}

const FILLER_WORDS = new Set(["a", "an", "and", "at", "for", "in", "of", "on", "our", "program", "speaker", "the", "to", "with", "your"]);

function titleWords(title: string): Set<string> {
  return new Set(
    title.toLowerCase().split(/[^\p{L}\p{N}]+/u)
      .map((word) => word.replace(/s$/, ""))
      .filter((word) => word && !FILLER_WORDS.has(word))
  );
}

/**
 * Several members often post one event to Patch under different titles. Two
 * posts are the same when they share the town, street address, and start, and
 * most of the shorter title's words appear in the longer one. A post with no
 * time matches any time that day, and gives way to the post that has one.
 */
export function mergeRepeatedPosts(events: SourceObservation[]): SourceObservation[] {
  const kept: SourceObservation[] = [];
  const street = (event: SourceObservation) =>
    event.location.toLowerCase().match(/\b\d+\s+[a-z]+(?:\s+[a-z]+)?/)?.[0] ?? event.location.toLowerCase();
  const dateOnly = (event: SourceObservation) => startsAtEasternMidnight(event.date);
  for (const event of events) {
    const words = titleWords(event.title);
    const index = kept.findIndex((other) => {
      const sameStart = other.date.getTime() === event.date.getTime() ||
        (easternDateKey(other.date) === easternDateKey(event.date) && (dateOnly(other) || dateOnly(event)));
      if (!sameStart || other.town !== event.town || street(other) !== street(event)) return false;
      const [short, long] = [words, titleWords(other.title)].sort((a, b) => a.size - b.size);
      return short.size > 0 && [...short].filter((word) => long.has(word)).length / short.size >= 0.75;
    });
    if (index < 0) kept.push(event);
    else if (dateOnly(kept[index]) && !dateOnly(event)) kept[index] = event;
  }
  return kept;
}

function libraryObservation(
  source: EventSourcePolicy,
  event: { title: string; start: Date; end: Date | null; href: string }
): SourceObservation {
  const url = new URL(event.href, source.url);
  return {
    title: event.title,
    description: "",
    date: event.start,
    endDate: event.end,
    location: source.name,
    town: source.town,
    category: categoryOf(event.title, source.name),
    status: "scheduled",
    availability: "unknown",
    sourceId: source.id,
    sourceEventId: `${url.pathname}@${event.start.toISOString()}`,
    sourceUrl: url.toString(),
  };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Jan 06, 2027" → "2027-01-06". */
function isoDay(day: string): string {
  const [, month, date, year] = day.match(/^(\w{3}) (\d{1,2}), (\d{4})$/) ?? [];
  return `${year}-${String(MONTHS.indexOf((month ?? "").toLowerCase()) + 1).padStart(2, "0")}-${(date ?? "").padStart(2, "0")}`;
}

function to24Hour(hour: string, minute: string, meridiem: string): string {
  const base = Number(hour) % 12;
  return `${String(/pm/i.test(meridiem) ? base + 12 : base).padStart(2, "0")}:${minute}`;
}

function tooltipDate(cells: string, label: string, timezone: string): Date | null {
  const match = cells.match(
    new RegExp(`\\b${label}\\s+(\\d{2})-(\\d{2})-(\\d{4})(?:\\s+(\\d{1,2}):(\\d{2})\\s*([ap]m))?`, "i")
  );
  if (!match) return null;
  const [, month, day, year, hour, minute, meridiem] = match;
  const time = hour ? to24Hour(hour, minute, meridiem) : "00:00";
  const date = parseSourceDateTime(`${year}-${month}-${day} ${time}:00`, timezone);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** RunSignUp writes "1/9/2027 09:30" in the race's local time. */
function raceStart(value: string, timezone: string): Date | null {
  const match = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{2}:\d{2})$/);
  if (!match) return null;
  const [, month, day, year, time] = match;
  const date = parseSourceDateTime(
    `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")} ${time}:00`, timezone
  );
  return Number.isNaN(date.getTime()) ? null : date;
}
