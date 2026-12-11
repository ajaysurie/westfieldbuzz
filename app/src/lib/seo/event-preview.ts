import { formatTimeRange } from "@/lib/events/display-text";
import type { SearchableEvent } from "@/lib/search/event-retrieval";

function easternTime(value: string | null): string {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
}

/** The day and time line on an event's share image, by the card's rules: a
 * listing with no time shows only the day, never "12:00 AM". */
export function previewWhen(event: Pick<SearchableEvent, "date" | "endDate">): string {
  const date = new Date(event.date);
  if (Number.isNaN(date.getTime())) return "";
  const day = date.toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const time = formatTimeRange(easternTime(event.date), easternTime(event.endDate));
  return time && time !== "Time TBA" ? `${day} · ${time}` : day;
}
