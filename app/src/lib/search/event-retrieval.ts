import type {
  EventAvailability,
  EventCategory,
  EventFreshness,
  EventStatus,
} from "@/lib/events/types";
import { startsAtEasternMidnight } from "@/lib/events/upcoming";
import {
  SEARCH_TIME_ZONE,
  localDateString,
  type SearchIntent,
  type TimeOfDay,
} from "./event-intent";

/** Guards runaway reads only. Results come in date order, so a cap below the
 * 90-day total (about 1,600 events) hides the latest weeks from search. */
export const MAX_RETRIEVED_EVENTS = 3000;
export const DEFAULT_SEARCH_HORIZON_DAYS = 90;

export type FactMatch = "known-match" | "known-mismatch" | "unknown";
export type SearchFactName = "age" | "cost" | "environment" | "registration" | "accessibility" | "travelTime";
export type SearchFactEvidence = Partial<Record<SearchFactName, "known" | "unknown">>;

export interface SearchableEvent {
  id: string;
  title: string;
  description: string;
  date: string;
  endDate: string | null;
  location: string;
  town: string;
  category: EventCategory;
  status: EventStatus;
  availability: EventAvailability;
  publicationStatus: "published";
  freshnessStatus: EventFreshness;
  sourceUrl: string;
  /** Real photo from the source, when it supplied one. */
  imageUrl?: string;
  sourceId: string;
  lastVerifiedAt: string;
  tags: string[];
  minAge: number | null;
  maxAge: number | null;
  costAmount: number | null;
  isFree: boolean | null;
  environment: "indoor" | "outdoor" | null;
  registration: "required" | "drop-in" | null;
  accessibility: string[];
  driveMinutes: number | null;
  /** Evidence-backed facts only; omitted fields are deliberately unknown. */
  factEvidence: SearchFactEvidence;
}
export interface EventQueryWindow {
  from: Date;
  to: Date;
  limit: number;
}

export interface EventRepository {
  listPublishedEvents(window: EventQueryWindow): Promise<SearchableEvent[]>;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function localBoundary(date: string, endOfDay = false): Date {
  // America/New_York is UTC-04 in summer and UTC-05 in winter. Noon-based
  // conversion lets Intl determine the local calendar date, then we walk to
  // the requested boundary without requiring a timezone dependency.
  const targetHour = endOfDay ? 23 : 0;
  let guess = new Date(`${date}T${String(targetHour).padStart(2, "0")}:${endOfDay ? "59:59.999" : "00:00.000"}Z`);
  for (let index = 0; index < 3; index += 1) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: SEARCH_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    }).formatToParts(guess);
    const value = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((part) => part.type === type)?.value);
    const rendered = `${value("year")}-${String(value("month")).padStart(2, "0")}-${String(value("day")).padStart(2, "0")}`;
    const dayDelta = Math.round(
      (Date.parse(`${date}T12:00:00Z`) - Date.parse(`${rendered}T12:00:00Z`)) /
        86_400_000
    );
    const hourDelta = targetHour - value("hour");
    guess = new Date(guess.valueOf() + dayDelta * 86_400_000 + hourDelta * 3_600_000);
  }
  return guess;
}

/** Today through the default horizon: the window for a search with no dates. */
export function defaultQueryWindow(now = new Date()): EventQueryWindow {
  const today = localDateString(now);
  return {
    from: localBoundary(today),
    to: addDays(localBoundary(today, true), DEFAULT_SEARCH_HORIZON_DAYS),
    limit: MAX_RETRIEVED_EVENTS,
  };
}

export function queryWindowForIntent(
  intent: SearchIntent,
  now = new Date()
): EventQueryWindow {
  const today = localDateString(now);
  const startDate = intent.dateWindow?.startDate ?? today;
  const endDate = intent.dateWindow?.endDate;
  const from = localBoundary(startDate);
  const to = endDate
    ? localBoundary(endDate, true)
    : addDays(localBoundary(today, true), DEFAULT_SEARCH_HORIZON_DAYS);
  return { from, to, limit: MAX_RETRIEVED_EVENTS };
}

function eventLocalParts(dateString: string): { date: string; hour: number } | null {
  const date = new Date(dateString);
  if (Number.isNaN(date.valueOf())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: SEARCH_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    date: `${value("year")}-${String(value("month")).padStart(2, "0")}-${String(value("day")).padStart(2, "0")}`,
    hour: value("hour"),
  };
}

function matchesTimeOfDay(hour: number, requested: TimeOfDay[]): boolean {
  return requested.some((part) => {
    if (part === "morning") return hour >= 5 && hour < 12;
    if (part === "afternoon") return hour >= 12 && hour < 17;
    return hour >= 17 || hour < 5;
  });
}

function normalized(value: string): string {
  return value.trim().toLowerCase();
}

function evidenceKnown(event: SearchableEvent, fact: SearchFactName): boolean {
  return event.factEvidence[fact] === "known";
}

export function factMatch(
  event: SearchableEvent,
  fact: SearchFactName,
  matches: boolean
): FactMatch {
  if (!evidenceKnown(event, fact)) return "unknown";
  return matches ? "known-match" : "known-mismatch";
}

export function eventMatchesIntent(
  event: SearchableEvent,
  intent: SearchIntent
): boolean {
  if (
    event.publicationStatus !== "published" ||
    event.freshnessStatus !== "current" ||
    !["scheduled", "rescheduled", "weather-dependent"].includes(event.status) ||
    event.availability === "sold-out"
  ) {
    return false;
  }

  const local = eventLocalParts(event.date);
  if (!local) return false;
  if (
    intent.dateWindow &&
    (local.date < intent.dateWindow.startDate ||
      local.date > intent.dateWindow.endDate)
  ) {
    return false;
  }
  if (intent.timeOfDay.length && !matchesTimeOfDay(local.hour, intent.timeOfDay)) {
    return false;
  }
  if (intent.towns.length && !intent.towns.some((town) => normalized(town) === normalized(event.town))) {
    return false;
  }
  if (intent.categories.length && !intent.categories.includes(event.category)) {
    return false;
  }
  if (intent.exclusions.categories.includes(event.category)) return false;

  const haystack = normalized(`${event.title} ${event.description} ${event.tags.join(" ")}`);
  if (intent.exclusions.keywords.some((word) => haystack.includes(normalized(word)))) {
    return false;
  }
  // When there is no structured category/town anchor, retain a keyword as a
  // hard subject constraint. With an anchor it is a ranking signal, avoiding
  // false negatives from generic phrasing such as “Friday night”.
  if (intent.keywords.length && !intent.categories.length && !intent.towns.length && !intent.keywords.some((word) => haystack.includes(normalized(word)))) {
    return false;
  }
  if (intent.partyAges.length) {
    const ageMatches = event.minAge != null || event.maxAge != null
      ? !intent.partyAges.some(
        (age) =>
          (event.minAge != null && age < event.minAge) ||
          (event.maxAge != null && age > event.maxAge)
      )
      : false;
    if (factMatch(event, "age", ageMatches) !== "known-match") return false;
  }
  if (intent.environment && factMatch(event, "environment", event.environment === intent.environment) !== "known-match") return false;
  if (intent.maxDriveMinutes != null) {
    if (factMatch(event, "travelTime", event.driveMinutes != null && event.driveMinutes <= intent.maxDriveMinutes) !== "known-match") return false;
  }
  if (intent.budget?.freeOnly && factMatch(event, "cost", event.isFree === true) !== "known-match") return false;
  if (intent.budget?.maxAmount != null && !intent.budget.freeOnly) {
    if (factMatch(event, "cost", event.costAmount != null && event.costAmount <= intent.budget.maxAmount) !== "known-match") return false;
  }
  if (intent.registration && factMatch(event, "registration", event.registration === intent.registration) !== "known-match") return false;
  if (intent.availability.length && !intent.availability.includes(event.availability as never)) {
    return false;
  }
  if (
    intent.accessibility.length &&
    factMatch(event, "accessibility", intent.accessibility.every((need) => event.accessibility.includes(need))) !== "known-match"
  ) {
    return false;
  }
  return true;
}

export function filterEvents(
  events: SearchableEvent[],
  intent: SearchIntent
): SearchableEvent[] {
  return events.filter((event) => eventMatchesIntent(event, intent));
}

/** True when a fact the source stated rules the event out. A missing fact never does. */
function statedFactsConflict(event: SearchableEvent, intent: SearchIntent): boolean {
  const { budget } = intent;
  if (budget?.freeOnly && (event.isFree === false || (event.costAmount ?? 0) > 0)) return true;
  if (budget?.maxAmount != null && !budget.freeOnly && (event.costAmount ?? 0) > budget.maxAmount) return true;
  if (intent.environment && event.environment && event.environment !== intent.environment) return true;
  if (intent.registration && event.registration && event.registration !== intent.registration) return true;
  if (intent.registration === "drop-in" && event.availability === "registration-required") return true;
  if (intent.maxDriveMinutes != null && (event.driveMinutes ?? 0) > intent.maxDriveMinutes) return true;
  if (
    intent.availability.length &&
    event.availability !== "unknown" &&
    !intent.availability.includes(event.availability as never)
  ) {
    return true;
  }
  // A family's ages can span an event's range, so one fitting member is enough.
  return (
    intent.partyAges.length > 0 &&
    intent.partyAges.every((age) => age < (event.minAge ?? 0) || age > (event.maxAge ?? Infinity))
  );
}

/**
 * Objective eligibility only: publication, freshness, status, availability,
 * dates, town, exclusions, and facts the source stated. Most event docs state
 * no price, age, or setting, so a missing one passes and the model matcher
 * judges it, along with category and keywords, from the event's text.
 */
export function hardBoundsMatch(
  event: SearchableEvent,
  intent: SearchIntent
): boolean {
  if (
    event.publicationStatus !== "published" ||
    event.freshnessStatus !== "current" ||
    !["scheduled", "rescheduled", "weather-dependent"].includes(event.status) ||
    event.availability === "sold-out"
  ) {
    return false;
  }

  const local = eventLocalParts(event.date);
  if (!local) return false;
  if (
    intent.dateWindow &&
    (local.date < intent.dateWindow.startDate ||
      local.date > intent.dateWindow.endDate)
  ) {
    return false;
  }
  // A midnight start means the source gave only a date, so no part of the day
  // rules it out.
  if (
    intent.timeOfDay.length &&
    !startsAtEasternMidnight(new Date(event.date)) &&
    !matchesTimeOfDay(local.hour, intent.timeOfDay)
  ) {
    return false;
  }
  if (intent.towns.length && !intent.towns.some((town) => normalized(town) === normalized(event.town))) {
    return false;
  }
  if (statedFactsConflict(event, intent)) return false;
  if (intent.exclusions.categories.includes(event.category)) return false;
  const haystack = normalized(`${event.title} ${event.description} ${event.tags.join(" ")}`);
  if (intent.exclusions.keywords.some((word) => haystack.includes(normalized(word)))) {
    return false;
  }
  return true;
}
