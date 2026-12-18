"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import type { Timestamp } from "firebase/firestore";
import type { Event } from "@/lib/firestore";
import { EVENT_CATEGORY_COLORS as CATEGORY_COLORS } from "@/lib/event-categories";
import EventStatusBadge, { hasNoteworthyStatus } from "@/components/EventStatusBadge";
import { formatTimeRange, townSuffix } from "@/lib/events/display-text";
import { effectiveAvailability } from "@/lib/events/feed-order";

/** Server-rendered pages pass ISO strings; Timestamps do not serialize to the client. */
type DateValue = Timestamp | string | null | undefined;

function toDate(value: DateValue): Date | null {
  if (!value) return null;
  return typeof value === "object" && value.toDate ? value.toDate() : new Date(value as string);
}

export function formatEventDate(timestamp: DateValue): string {
  const date = toDate(timestamp);
  if (!date) return "Date to be confirmed";
  return date.toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

export function formatEventTime(timestamp: DateValue): string {
  const date = toDate(timestamp);
  if (!date) return "";
  return date.toLocaleTimeString("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Feeds often send the title, or a cut-off copy of it, as the description. */
function onlyRepeatsTitle(description: string, title: string): boolean {
  const flatten = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const body = flatten(description);
  return body.length > 0 && flatten(title).startsWith(body);
}


export type EventCardEvent = Pick<
  Event,
  "id" | "title" | "description" | "location" | "town" | "category" | "status" | "availability" | "freshnessStatus" | "imageUrl"
> & { date: DateValue; endDate: DateValue };

interface EventCardProps {
  event: EventCardEvent;
  dark?: boolean;
  showInterested?: boolean;
  recurrenceLabel?: string;
  saved?: boolean;
  /** Lists grouped under a day heading already name the date. */
  showDate?: boolean;
}

/**
 * A source photo, or the start time on the category color when there is no
 * photo or it fails to load. Venue CDNs do fail, and a hidden image used to
 * leave an empty tile. The ref check covers an image that failed before
 * hydration attached onError.
 */
function EventArt({ src, tile }: { src: string | null; tile: { label: string; bg: string; text: string } }) {
  const [failed, setFailed] = useState(false);
  const image = useCallback((element: HTMLImageElement | null) => {
    if (element?.complete && element.naturalWidth === 0) setFailed(true);
  }, []);

  if (src && !failed) {
    return (
      // Real source photos come from many venue CDNs, so a plain lazy img
      // avoids allowlisting every host in next/image.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        ref={image}
        src={src}
        alt=""
        loading="lazy"
        className="event-card__photo"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span className="event-card__time-tile" style={{ background: tile.bg, color: tile.text }}>
      {tile.label}
    </span>
  );
}

export default function EventCard({ event, dark = false, recurrenceLabel, saved = false, showDate = true }: EventCardProps) {
  const startTime = formatEventTime(event.date);
  const endTime = formatEventTime(event.endDate);
  const timeRange = formatTimeRange(startTime, endTime);
  const town = townSuffix(event.location, event.town);
  const categoryColors = CATEGORY_COLORS[event.category] ?? { bg: "#e8eef2", text: "#31506b" };
  const statusProps = {
    status: event.status,
    availability: effectiveAvailability(event),
    freshness: event.freshnessStatus,
  };
  const photo = typeof event.imageUrl === "string" && /^https?:\/\//i.test(event.imageUrl) ? event.imageUrl : null;
  const tileLabel = !startTime
    ? "All day"
    : timeRange === "All day" || timeRange === "Time TBA" ? timeRange : startTime;
  const when = showDate
    ? `${formatEventDate(event.date)}${timeRange ? ` · ${timeRange}` : ""}`
    : timeRange || "Time to be confirmed";

  return (
    <article className={`event-card${dark ? " event-card--dark" : ""}`}>
      {/* The title link stretches over the whole card, so the art is decoration. */}
      <div className="event-card__art" aria-hidden="true">
        <EventArt
          src={photo}
          tile={{
            label: tileLabel,
            bg: categoryColors.bg,
            text: categoryColors.text,
          }}
        />
      </div>
      <div className="event-card__body">
        <div className="event-card__topline">
          <span className="event-card__chips">
            {hasNoteworthyStatus(statusProps) && <EventStatusBadge {...statusProps} compact />}
            {event.category && (
              <span
                className="event-card__category"
                style={{ background: categoryColors.bg, color: categoryColors.text }}
              >
                {event.category}
              </span>
            )}
            {recurrenceLabel && (
              <span className="event-card__recurrence">↻ {recurrenceLabel}</span>
            )}
            {saved && <span className="event-card__saved">★ Saved</span>}
          </span>
        </div>
        <Link href={`/events/${encodeURIComponent(event.id)}`} className="event-card__title">
          {event.title}
        </Link>
        <p className="event-card__when">{when}</p>
        <p className="event-card__where">{town ? `${event.location} · ${town}` : event.location}</p>
        {event.description && !onlyRepeatsTitle(event.description, event.title) && (
          <p className="event-card__description">{event.description}</p>
        )}
      </div>
    </article>
  );
}
