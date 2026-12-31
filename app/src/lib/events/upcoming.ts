/**
 * Whether an event is already over, so lists can stop showing it as something
 * to go to. Same-day lists load from Eastern midnight, which keeps this
 * morning's events on the page all evening without this check.
 */

const HOUR_MS = 60 * 60 * 1000;

/** How long an event with no end time is assumed to run; long enough for a
 * noon-to-4 fair whose listing gives only the start. */
const DEFAULT_RUN_MS = 5 * HOUR_MS;

const EASTERN_CLOCK = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "numeric",
  hourCycle: "h23",
});

/** Sources publish date-only listings as a midnight start with no end time. */
export function startsAtEasternMidnight(date: Date): boolean {
  const parts = EASTERN_CLOCK.formatToParts(date);
  const value = (type: "hour" | "minute") => Number(parts.find((part) => part.type === type)?.value);
  return value("hour") === 0 && value("minute") === 0;
}

export function hasEnded(event: { date: Date; endDate: Date | null }, now: Date): boolean {
  const start = event.date.getTime();
  const end = event.endDate && event.endDate.getTime() > start
    ? event.endDate.getTime()
    : startsAtEasternMidnight(event.date)
      ? start + 24 * HOUR_MS
      : start + DEFAULT_RUN_MS;
  return end <= now.getTime();
}
