/**
 * Day boundaries in Eastern time. The site's server runs in UTC, so
 * setHours(0) there is 7 or 8 PM Eastern the evening before.
 */

const EASTERN_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const EASTERN_OFFSET = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  timeZoneName: "shortOffset",
});

/** The instant Eastern midnight began on the Eastern day containing `date`. */
export function easternMidnight(date: Date): Date {
  const key = EASTERN_DATE.format(date);
  // 05:00 UTC is midnight or 1 AM Eastern, always before the 2 AM switch, so
  // this is the offset at midnight even on the two daylight saving days.
  const offset = EASTERN_OFFSET.formatToParts(new Date(`${key}T05:00:00Z`))
    .find((part) => part.type === "timeZoneName")?.value ?? "GMT-5";
  const hours = Number(offset.replace("GMT", "")) || -5;
  const sign = hours < 0 ? "-" : "+";
  return new Date(`${key}T00:00:00${sign}${String(Math.abs(hours)).padStart(2, "0")}:00`);
}

/** Eastern midnight `days` days after the Eastern day containing `date`. */
export function easternMidnightAfter(date: Date, days: number): Date {
  return easternMidnight(new Date(easternMidnight(date).getTime() + days * 24 * 60 * 60 * 1000 + 12 * 60 * 60 * 1000));
}
