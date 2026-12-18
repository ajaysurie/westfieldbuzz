import type { SearchableEvent } from "@/lib/search/event-retrieval";
import { SITE_ORIGIN } from "@/lib/site";

const LOCAL_TIME_ZONE = "America/New_York";

/** RFC 5545 requires a definition for every TZID used; Outlook enforces it. */
const VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  `TZID:${LOCAL_TIME_ZONE}`,
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:-0500",
  "TZOFFSETTO:-0400",
  "TZNAME:EDT",
  "DTSTART:20070311T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:-0400",
  "TZOFFSETTO:-0500",
  "TZNAME:EST",
  "DTSTART:20071104T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
];

export interface CalendarEventInput {
  id: string;
  title: string;
  description: string;
  start: Date;
  end: Date | null;
  location: string;
  town?: string;
  sourceUrl?: string;
  cancelled?: boolean;
}

function escapeCalendarText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function localParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: LOCAL_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "00";
  return {
    ymd: `${get("year")}${get("month")}${get("day")}`,
    hms: `${get("hour")}${get("minute")}${get("second")}`,
  };
}

function localCalendarDate(date: Date): string {
  const { ymd, hms } = localParts(date);
  return `${ymd}T${hms}`;
}

/**
 * Multi-day festivals often store `startDay 10:00` through `endDay 17:00` as a
 * single span even though daily hours are 10 AM to 5 PM. Keep the exported
 * VEVENT on the start day's window instead of blocking 30+ continuous hours.
 */
function exportEndCalendarDate(start: Date, end: Date | null): string {
  const effectiveEnd = end ?? new Date(start.getTime() + 60 * 60 * 1000);
  const durationHours = (effectiveEnd.getTime() - start.getTime()) / 3_600_000;
  if (durationHours > 16) {
    const startLocal = localParts(start);
    const endLocal = localParts(effectiveEnd);
    if (startLocal.ymd !== endLocal.ymd && endLocal.hms > startLocal.hms) {
      return `${startLocal.ymd}T${endLocal.hms}`;
    }
  }
  return localCalendarDate(effectiveEnd);
}

function utcCalendarDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

const encoder = new TextEncoder();

/** RFC 5545 §3.1: lines longer than 75 octets continue with CRLF + space. */
function foldLine(line: string): string {
  if (encoder.encode(line).length <= 75) return line;
  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    // Continuation lines spend one octet on the leading space.
    const limit = chunks.length === 0 ? 75 : 74;
    if (currentBytes + bytes > limit) {
      chunks.push(current);
      current = "";
      currentBytes = 0;
    }
    current += char;
    currentBytes += bytes;
  }
  chunks.push(current);
  return chunks.join("\r\n ");
}

function eventLines(event: CalendarEventInput, generatedAt: Date): string[] {
  const description = [event.description, event.sourceUrl ? `Source: ${event.sourceUrl}` : ""]
    .filter(Boolean)
    .join("\n\n");
  return [
    "BEGIN:VEVENT",
    `UID:${escapeCalendarText(`${event.id}@westfieldbuzz.com`)}`,
    `DTSTAMP:${utcCalendarDate(generatedAt)}`,
    `DTSTART;TZID=${LOCAL_TIME_ZONE}:${localCalendarDate(event.start)}`,
    `DTEND;TZID=${LOCAL_TIME_ZONE}:${exportEndCalendarDate(event.start, event.end)}`,
    `SUMMARY:${escapeCalendarText(event.title)}`,
    `LOCATION:${escapeCalendarText([event.location, event.town].filter(Boolean).join(", "))}`,
    `DESCRIPTION:${escapeCalendarText(description)}`,
    `URL:${SITE_ORIGIN}/events/${encodeURIComponent(event.id)}`,
    ...(event.cancelled ? ["STATUS:CANCELLED"] : []),
    "END:VEVENT",
  ];
}

/**
 * One VCALENDAR holding the given events. With a `name`, it carries the
 * subscription hints calendar apps use for a feed.
 */
export function buildCalendar(
  events: CalendarEventInput[],
  options: { name?: string; generatedAt?: Date } = {},
): string {
  const generatedAt = options.generatedAt ?? new Date();
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Westfield Buzz//Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    ...(options.name
      ? [
          `X-WR-CALNAME:${escapeCalendarText(options.name)}`,
          `X-WR-TIMEZONE:${LOCAL_TIME_ZONE}`,
          "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
          "X-PUBLISHED-TTL:PT6H",
        ]
      : []),
    ...VTIMEZONE,
    ...events.flatMap((event) => eventLines(event, generatedAt)),
    "END:VCALENDAR",
  ];
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}

/** A subscribable feed of published events, cached at the edge for an hour. */
export function calendarFeedResponse(
  events: SearchableEvent[],
  options: { name: string; filename: string; generatedAt?: Date },
): Response {
  const calendar = buildCalendar(
    events.map((event) => ({
      id: event.id,
      title: event.title,
      description: event.description,
      start: new Date(event.date),
      end: event.endDate ? new Date(event.endDate) : null,
      location: event.location,
      town: event.town,
      sourceUrl: event.sourceUrl,
      cancelled: event.status === "cancelled",
    })),
    options,
  );
  return new Response(calendar, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="${options.filename}"`,
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
