import type { Event } from "@/lib/firestore";
import { HOME_TOWN } from "@/lib/site";

const SOLD_OUT_RE = /\b(at capacity|sold out|registration (?:is )?closed|no longer accepting registrations)\b/i;
const WAITLIST_RE = /\b(waitlist(?:ed| only)?|wait list(?:ed| only)?)\b/i;
const LIBRARY_VENUE_RE = /\blibrary\b|libcal|librarycalendar|mylibrary\.digital|wmlnj\.org/i;
const CORE_NEIGHBORS = new Set(["scotch plains", "cranford", "fanwood", "garwood", "summit"]);
const MULTI_DAY_HOURS = 18;

type DateValue = Event["date"] | string | null;

/** What dedupe reads. Client events carry Timestamps, server events ISO strings. */
type DedupableEvent = Pick<Event, "title" | "description" | "imageUrl" | "sourceUrl"> & {
  date: DateValue;
  endDate: DateValue;
};

function toDate(value: DateValue): Date | null {
  if (!value) return null;
  return typeof value === "object" && typeof value.toDate === "function"
    ? value.toDate()
    : new Date(value as string);
}

function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\b(20\d{2})\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function easternHourKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

function easternDateKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * Infers sold-out or waitlist availability when the organizer puts it directly
 * in the title or description even if the structured field is unset.
 */
export function effectiveAvailability(event: Pick<Event, "availability" | "title" | "description">): string | undefined {
  if (event.availability === "sold-out" || event.availability === "waitlist") {
    return event.availability;
  }
  const text = `${event.title ?? ""} ${event.description ?? ""}`;
  if (SOLD_OUT_RE.test(text)) return "sold-out";
  if (WAITLIST_RE.test(text)) return "waitlist";
  return event.availability;
}

export function isRestrictedEvent(
  event: Pick<Event, "status" | "availability" | "title" | "description">,
): boolean {
  if (event.status === "cancelled" || event.status === "postponed") return true;
  const avail = effectiveAvailability(event);
  return avail === "sold-out" || avail === "waitlist";
}

function richnessScore(event: DedupableEvent): number {
  let score = 0;
  if (event.imageUrl && /^https?:\/\//i.test(event.imageUrl)) score += 3;
  if (event.description && event.description.trim().length > 24) score += 2;
  if (event.sourceUrl && /^https?:\/\//i.test(event.sourceUrl)) score += 2;
  if (event.endDate) score += 1;
  return score;
}

/**
 * Collapses duplicate listings for the same event in the same hour (for example
 * when two sources ingest the same ribbon-cutting or grand opening, even if one
 * adds "and Ribbon Cutting" to the end of the title).
 */
export function dedupeDayEvents<T extends DedupableEvent>(events: T[]): T[] {
  const kept: Array<{ event: T; norm: string; hour: string }> = [];

  for (const event of events) {
    const start = toDate(event.date);
    const norm = normalizeTitle(event.title);
    const hour = start ? easternHourKey(start) : "";
    const matchIndex = kept.findIndex((entry) => {
      if (entry.hour !== hour) return false;
      if (entry.norm === norm) return true;
      const shorter = Math.min(entry.norm.length, norm.length);
      return shorter >= 12 && (entry.norm.startsWith(norm) || norm.startsWith(entry.norm));
    });
    if (matchIndex === -1) {
      kept.push({ event, norm, hour });
    } else if (richnessScore(event) > richnessScore(kept[matchIndex].event)) {
      kept[matchIndex] = { event, norm, hour };
    }
  }

  return kept.map((entry) => entry.event);
}

/**
 * Deduplicates same-day repeats and places attendable events before sold-out,
 * waitlisted, or cancelled listings while keeping each group chronological.
 */
export function orderDayEvents(events: Event[]): Event[] {
  const unique = dedupeDayEvents(events);
  const open: Event[] = [];
  const restricted: Event[] = [];
  for (const event of unique) {
    if (isRestrictedEvent(event)) restricted.push(event);
    else open.push(event);
  }
  return [...open, ...restricted];
}

function isLibraryEvent(event: Pick<Event, "location" | "sourceUrl">): boolean {
  return LIBRARY_VENUE_RE.test(`${event.location ?? ""} ${event.sourceUrl ?? ""}`);
}

/**
 * Selects up to `limit` varied events for a collapsed homepage day preview so
 * a cluster of 9:30 AM out-of-town library storytimes does not hide Westfield
 * or evening/venue events behind "Show more". Returned in chronological order.
 */
export function pickDayPreview(orderedDayEvents: Event[], limit = 5): Event[] {
  if (orderedDayEvents.length <= limit) return orderedDayEvents;

  const pickedIndices: number[] = [];
  const pickedSet = new Set<number>();
  const usedVenues = new Set<string>();
  const usedTowns = new Set<string>();
  let libraryCount = 0;

  const venueKey = (event: Event) => {
    const loc = (event.location ?? "").toLowerCase().split(",")[0].trim();
    return `${(event.town ?? "").toLowerCase().trim()}|${loc}`;
  };

  while (pickedIndices.length < limit) {
    let bestIndex = -1;
    let bestScore = -Infinity;

    for (let i = 0; i < orderedDayEvents.length; i += 1) {
      if (pickedSet.has(i)) continue;
      const event = orderedDayEvents[i];
      const town = (event.town ?? "").toLowerCase().trim();
      const venue = venueKey(event);
      const library = isLibraryEvent(event);
      const start = toDate(event.date);

      let score = 0;
      if (isRestrictedEvent(event)) score -= 20;
      if (town === HOME_TOWN.toLowerCase()) score += 3.5;
      else if (CORE_NEIGHBORS.has(town)) score += 1;

      if (!library) score += 2.5;
      else if (libraryCount >= 2) score -= 2.5;

      if (venue && usedVenues.has(venue)) score -= 4;
      if (town && !usedTowns.has(town)) score += 1;

      if (event.imageUrl && /^https?:\/\//i.test(event.imageUrl)) score += 1.5;
      if (start) {
        const { hour } = easternWeekdayAndHour(start);
        if (hour >= 17) score += 1.5;
      }

      if (score > bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }

    if (bestIndex === -1) break;
    const chosen = orderedDayEvents[bestIndex];
    pickedIndices.push(bestIndex);
    pickedSet.add(bestIndex);
    const v = venueKey(chosen);
    if (v) usedVenues.add(v);
    const t = (chosen.town ?? "").toLowerCase().trim();
    if (t) usedTowns.add(t);
    if (isLibraryEvent(chosen)) libraryCount += 1;
  }

  return pickedIndices
    .sort((a, b) => a - b)
    .map((index) => orderedDayEvents[index]);
}

function isLongContinuousSpan(event: Event): boolean {
  const start = toDate(event.date);
  const end = toDate(event.endDate);
  if (!start || !end) return false;
  return (end.getTime() - start.getTime()) / 3_600_000 > MULTI_DAY_HOURS;
}

function easternWeekdayAndHour(date: Date): { weekday: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "";
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  return { weekday, hour };
}

/**
 * Chooses up to `count` attendable, varied highlights for the homepage's
 * "Three to try" row. Prefers open events across distinct categories and days,
 * with a mild boost for weekend and evening outings.
 */
export function pickHighlights(events: Event[], count = 3): Event[] {
  const unique = dedupeDayEvents(events).filter((event) => !isRestrictedEvent(event));
  if (unique.length < count) return [];

  const cleanCandidates = unique.filter((event) => !isLongContinuousSpan(event));
  const pool = cleanCandidates.length >= count ? cleanCandidates : unique;

  const picked: Event[] = [];
  const usedIds = new Set<string>();
  const usedCategories = new Set<string>();
  const usedDays = new Set<string>();
  const usedTowns = new Set<string>();
  const usedVenues = new Set<string>();

  const venueKey = (location?: string) => (location ?? "").toLowerCase().split(",")[0].trim();

  const candidateScore = (event: Event, index: number): number => {
    let score = 0;
    const start = toDate(event.date);
    const dayKey = start ? easternDateKey(start) : "";
    const town = (event.town ?? "").toLowerCase().trim();
    const venue = venueKey(event.location);
    if (event.category && !usedCategories.has(event.category)) score += 6;
    if (venue && !usedVenues.has(venue)) score += 5;
    else if (venue && usedVenues.has(venue)) score -= 6;
    if (town && !usedTowns.has(town)) {
      score += 4;
      if (town === HOME_TOWN.toLowerCase()) score += 1.5;
    }
    if (dayKey && !usedDays.has(dayKey)) score += 3;
    if (!isLibraryEvent(event)) score += 1.5;
    if (event.imageUrl && /^https?:\/\//i.test(event.imageUrl)) score += 3;
    if (event.description && event.description.trim().length > 25) score += 2;
    if (event.category === "Family & Kids" || event.category === "Music" || event.category === "Food & Drink" || event.category === "Arts & Culture" || event.category === "Entertainment") {
      score += 2;
    }
    if (start) {
      const { weekday, hour } = easternWeekdayAndHour(start);
      if (weekday === "Fri" || weekday === "Sat" || weekday === "Sun") score += 2.5;
      else if (hour >= 17) score += 1.5;
    }
    // Mild bias toward sooner events so the picks feel timely.
    score -= Math.min(index, 12) * 0.25;
    return score;
  };

  while (picked.length < count) {
    let best: Event | null = null;
    let bestScore = -Infinity;
    for (let i = 0; i < pool.length; i += 1) {
      const event = pool[i];
      if (usedIds.has(event.id)) continue;
      const score = candidateScore(event, i);
      if (score > bestScore) {
        bestScore = score;
        best = event;
      }
    }
    if (!best) break;
    picked.push(best);
    usedIds.add(best.id);
    if (best.category) usedCategories.add(best.category);
    const town = (best.town ?? "").toLowerCase().trim();
    if (town) usedTowns.add(town);
    const venue = venueKey(best.location);
    if (venue) usedVenues.add(venue);
    const start = toDate(best.date);
    if (start) usedDays.add(easternDateKey(start));
  }

  return picked;
}
