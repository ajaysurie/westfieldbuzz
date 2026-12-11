"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import type { Timestamp } from "firebase/firestore";
import type { Event } from "@/lib/firestore";
import { EVENT_CATEGORY_COLORS as CATEGORY_COLORS } from "@/lib/event-categories";
import EventStatusBadge, { hasNoteworthyStatus } from "@/components/EventStatusBadge";
import { formatTimeRange, townSuffix } from "@/lib/events/display-text";

function toDate(timestamp: Timestamp | null | undefined): Date | null {
  if (!timestamp) return null;
  return timestamp.toDate ? timestamp.toDate() : new Date(timestamp as unknown as string);
}

export function formatEventDate(timestamp: Timestamp | null): string {
  const date = toDate(timestamp);
  if (!date) return "Date to be confirmed";
  return date.toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

export function formatEventTime(timestamp: Timestamp | null): string {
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

function mapsUrl(event: Event) {
  const destination = [event.location, event.town || "Westfield", "NJ"]
    .filter(Boolean)
    .join(", ");
  return `https://maps.google.com/?q=${encodeURIComponent(destination)}`;
}

interface EventCardProps {
  event: Event;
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
  const statusProps = { status: event.status, availability: event.availability, freshness: event.freshnessStatus };
  const photo = typeof event.imageUrl === "string" && /^https?:\/\//i.test(event.imageUrl) ? event.imageUrl : null;
  const tileLabel = !startTime
    ? "All day"
    : timeRange === "All day" || timeRange === "Time TBA" ? timeRange : startTime;
  const when = showDate
    ? `${formatEventDate(event.date)}${timeRange ? ` · ${timeRange}` : ""}`
    : timeRange || "Time to be confirmed";

  return (
    <article className={`event-card${dark ? " event-card--dark" : ""}`}>
      <Link
        href={`/events/${encodeURIComponent(event.id)}`}
        className="event-card__art"
        aria-label={`View ${event.title}`}
      >
        <EventArt
          src={photo}
          tile={{
            label: tileLabel,
            bg: categoryColors.bg,
            text: categoryColors.text,
          }}
        />
      </Link>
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
        <p className="event-card__where">
          <a href={mapsUrl(event)} target="_blank" rel="noopener noreferrer">
            {event.location}
          </a>
          {town ? ` · ${town}` : ""}
        </p>
        {event.description && !onlyRepeatsTitle(event.description, event.title) && (
          <p className="event-card__description">{event.description}</p>
        )}
      </div>
    </article>
  );
}
