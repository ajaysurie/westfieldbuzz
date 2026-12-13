"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import EventDetailActions from "@/components/EventDetailActions";
import FeedbackForm from "@/components/FeedbackForm";
import EventStatusBadge, { hasNoteworthyStatus } from "@/components/EventStatusBadge";
import { formatEventDate, formatEventTime } from "@/components/EventCard";
import { getPublishedEventById, type Event } from "@/lib/firestore";
import { formatTimeRange, townSuffix } from "@/lib/events/display-text";
import { costAndAgeLabel } from "@/lib/events/doc-facts";
import { effectiveAvailability } from "@/lib/events/feed-order";

const TICKET_HOST_RE = /(eventbrite|ticketmaster|dice\.fm|luma|lu\.ma|seetickets|tix|showclix|humanitix|eventeny|zeffy|givebutter)/i;

function primarySourceLabel(url: string): string {
  try {
    const parsed = new URL(url);
    if (TICKET_HOST_RE.test(parsed.hostname) || /\b(tickets?|register|rsvp)\b/i.test(parsed.pathname)) {
      return "See tickets";
    }
  } catch {
    // fall through
  }
  return "Organizer details";
}

function dateValue(value: Event["lastVerifiedAt"]): Date | null {
  if (!value) return null;
  return value.toDate ? value.toDate() : new Date(value as unknown as string);
}

function DetailState({
  title,
  children,
  retry,
}: {
  title: string;
  children: React.ReactNode;
  retry?: () => void;
}) {
  return (
    <div className="detail-shell detail-state">
      <h1>{title}</h1>
      <p>{children}</p>
      {retry ? <button type="button" onClick={retry}>Try again</button> : <Link href="/">See what&apos;s on this week</Link>}
    </div>
  );
}

export default function EventDetailClient({ id }: { id: string }) {
  const [event, setEvent] = useState<Event | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const heroImgRef = useCallback((el: HTMLImageElement | null) => {
    if (el?.complete && el.naturalWidth === 0) setPhotoFailed(true);
  }, []);

  const loadEvent = useCallback(async () => {
    setLoading(true);
    setError(false);
    setPhotoFailed(false);
    try {
      setEvent(await getPublishedEventById(id));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadEvent();
  }, [loadEvent]);

  if (loading) {
    // A quiet placeholder in the page's own shape, not a full-screen message
    // that flashes before every event.
    return (
      <div className="detail-stage" aria-busy="true">
        <div className="detail-shell detail-skeleton">
          <span className="sr-only">Loading event</span>
          <span className="detail-skeleton__line detail-skeleton__line--back" />
          <span className="detail-skeleton__block" />
          <span className="detail-skeleton__line detail-skeleton__line--title" />
          <span className="detail-skeleton__line" />
          <span className="detail-skeleton__line detail-skeleton__line--short" />
        </div>
      </div>
    );
  }
  if (error) {
    return <DetailState title="This event didn't load" retry={() => void loadEvent()}>Check your connection and try again.</DetailState>;
  }
  if (!event) {
    return <DetailState title="This event isn't listed anymore">It may have ended, or the organizer took it down.</DetailState>;
  }

  const timeRange = formatTimeRange(formatEventTime(event.date), formatEventTime(event.endDate));
  const dateText = formatEventDate(event.date);
  const town = townSuffix(event.location, event.town);
  const where = [event.location, town].filter(Boolean).join(", ") || event.town || "Venue to be confirmed";
  const costAndAge = costAndAgeLabel({
    isFree: event.isFree ?? null,
    costAmount: event.costAmount ?? null,
    minAge: event.minAge ?? null,
    maxAge: event.maxAge ?? null,
  });
  const statusProps = {
    status: event.status,
    availability: effectiveAvailability(event),
    freshness: event.freshnessStatus,
  };
  const hasPhoto = !photoFailed && typeof event.imageUrl === "string" && /^https?:\/\//i.test(event.imageUrl);
  const verified = dateValue(event.lastVerifiedAt);
  // Some feeds send a relative path, which would open a 404 on this site.
  const sourceUrl = event.sourceUrl && /^https?:\/\//i.test(event.sourceUrl) ? event.sourceUrl : null;
  const sourceHost = sourceUrl
    ? (() => {
        try { return new URL(sourceUrl).hostname.replace(/^www\./, ""); }
        catch { return "the original listing"; }
      })()
    : "";
  const mapQuery = encodeURIComponent([event.location, event.town, "NJ"].filter(Boolean).join(", "));

  return (
    <div className="detail-stage">
      <div className="detail-shell">
        <Link href="/events" className="detail-back"><span aria-hidden="true">←</span> Back to calendar</Link>
        <div className="detail-grid">
          <article className="detail-main">
            {hasPhoto && (
              <div className="detail-hero">
                {/* Source photos come from many venue CDNs; see EventCard. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img ref={heroImgRef} src={event.imageUrl} alt="" aria-hidden="true" onError={() => setPhotoFailed(true)} />
                <span>{event.town || "Around Westfield"}</span>
              </div>
            )}
            <div className="detail-content">
              {hasNoteworthyStatus(statusProps) && <EventStatusBadge {...statusProps} />}
              <h1>{event.title}</h1>
              <p className="detail-when">
                <span>{dateText}</span>
                {timeRange && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="detail-when__time">{timeRange}</span>
                  </>
                )}
              </p>
              <p className="detail-where">{where}</p>
              {costAndAge && <p className="detail-cost-inline">{costAndAge}</p>}
              {sourceUrl && (
                <div className="detail-primary-cta">
                  <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="source-link source-link--prominent">
                    {primarySourceLabel(sourceUrl)} <span aria-hidden="true">↗</span>
                  </a>
                  <span className="detail-primary-cta__host">on {sourceHost}</span>
                </div>
              )}
              {event.description && <p className="detail-summary">{event.description}</p>}

              <EventDetailActions event={event} />

              {(event.category || costAndAge) && (
                // The date, time, venue, and town are already in the lines
                // above; only facts not shown there belong here.
                <dl className="detail-facts">
                  {event.category && <div><dt>Category</dt><dd>{event.category}</dd></div>}
                  {costAndAge && <div><dt>Cost & ages</dt><dd>{costAndAge}</dd></div>}
                </dl>
              )}

              <details className="detail-feedback">
                <summary>Something wrong with this listing?</summary>
                <FeedbackForm eventId={event.id} />
              </details>
            </div>
          </article>

          <aside className="detail-side" aria-label="Event source and location">
            <section className="detail-side-card">
              <h2>Original listing</h2>
              <p>
                {verified
                  ? `Checked ${verified.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric" })}. `
                  : ""}
                Details can change, so confirm before you go.
              </p>
              {sourceUrl ? (
                <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="source-link">
                  View on {sourceHost} <span aria-hidden="true">↗</span>
                </a>
              ) : (
                <p className="source-unavailable">The organizer&apos;s link isn&apos;t available.</p>
              )}
            </section>

            <section className="detail-side-card detail-map">
              <div>
                <h2>{event.location || "Venue to be confirmed"}</h2>
                <p>{event.town || "Westfield area"}, New Jersey</p>
                {event.location && (
                  <a href={`https://maps.google.com/?q=${mapQuery}`} target="_blank" rel="noopener noreferrer">
                    Open directions <span aria-hidden="true">↗</span>
                  </a>
                )}
              </div>
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}
