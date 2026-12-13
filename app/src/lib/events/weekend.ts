import { easternMidnight, easternMidnightAfter } from "./eastern-day";
import { hasEnded } from "./upcoming";

/**
 * The weekend window in Eastern time: Friday through Sunday, current
 * weekend when today is inside it, otherwise the coming one.
 */

export interface WeekendWindow {
  /** Eastern-midnight start. Clamped to today once the weekend begins. */
  from: Date;
  /** Eastern end-of-day Sunday. */
  to: Date;
  /** e.g. "September 18–20". */
  label: string;
  startKey: string;
  endKey: string;
  /** True when rolled forward past this weekend (e.g. Sunday evening after events end). */
  isNextWeekend: boolean;
}

const EASTERN_KEY_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function easternDateKey(date: Date): string {
  return EASTERN_KEY_FORMAT.format(date);
}

function easternParts(date: Date): { year: number; month: number; day: number; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    weekday: "short",
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: Number(value("year")),
    month: Number(value("month")),
    day: Number(value("day")),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(value("weekday")),
  };
}

function formatRangeLabel(startKey: string, endKey: string): string {
  const friday = new Date(`${startKey}T12:00:00Z`);
  const sunday = new Date(`${endKey}T12:00:00Z`);
  const monthDay = (date: Date) =>
    date.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric" });
  return friday.getUTCMonth() === sunday.getUTCMonth()
    ? `${friday.toLocaleDateString("en-US", { timeZone: "UTC", month: "long" })} ${friday.getUTCDate()}–${sunday.getUTCDate()}`
    : `${monthDay(friday)} – ${monthDay(sunday)}`;
}

export function addCalendarDays(key: string, days: number): string {
  const [year, month, day] = key.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days, 12));
  return shifted.toISOString().slice(0, 10);
}

export function weekendWindow(now: Date, weekOffset = 0): WeekendWindow {
  const eastern = easternParts(now);
  const todayMidnight = easternMidnight(now);
  // Days until Friday (5). Sat/Sun map to the Friday just past.
  const baseOffset = eastern.weekday === 6 ? -1 : eastern.weekday === 0 ? -2 : 5 - eastern.weekday;
  const fridayMidnight = easternMidnightAfter(todayMidnight, baseOffset + weekOffset * 7);
  const sundayMidnight = easternMidnightAfter(fridayMidnight, 2);
  const mondayMidnight = easternMidnightAfter(fridayMidnight, 3);
  const to = new Date(mondayMidnight.getTime() - 1);
  const from = weekOffset === 0 && todayMidnight > fridayMidnight ? todayMidnight : fridayMidnight;
  const startKey = easternDateKey(fridayMidnight);
  const endKey = easternDateKey(sundayMidnight);

  return {
    from,
    to,
    label: formatRangeLabel(startKey, endKey),
    startKey,
    endKey,
    isNextWeekend: weekOffset > 0,
  };
}

export function weekendWindowForFridayKey(fridayKey: string): WeekendWindow {
  const start = easternMidnight(new Date(`${fridayKey}T12:00:00Z`));
  const endKey = addCalendarDays(fridayKey, 2);
  const monday = easternMidnightAfter(start, 3);
  return {
    from: start,
    to: new Date(monday.getTime() - 1),
    label: formatRangeLabel(fridayKey, endKey),
    startKey: fridayKey,
    endKey,
    isNextWeekend: false,
  };
}

export function isInWeekendWindow(
  date: Date,
  window: Pick<WeekendWindow, "startKey" | "endKey">
): boolean {
  const key = easternDateKey(date);
  return key >= window.startKey && key <= window.endKey;
}

/**
 * Picks the upcoming weekend in Eastern time. On Sunday, once every unfiltered
 * event for this weekend has ended, rolls forward to next Friday–Sunday so the
 * view never lands on an empty "that's a wrap" screen.
 */
export function resolveUpcomingWeekend(
  now: Date,
  unfilteredEvents: ReadonlyArray<{ date: Date; endDate?: Date | null }>
): WeekendWindow {
  const current = weekendWindow(now, 0);
  if (easternParts(now).weekday !== 0) return current;

  const hasRemainingThisWeekend = unfilteredEvents.some(
    (event) => isInWeekendWindow(event.date, current) && !hasEnded({ date: event.date, endDate: event.endDate ?? null }, now)
  );
  return hasRemainingThisWeekend ? current : weekendWindow(now, 1);
}
