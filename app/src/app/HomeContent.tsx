"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Timestamp } from "firebase/firestore";
import EventCard from "@/components/EventCard";
import HighlightCard from "@/components/HighlightCard";
import { FridaySignup } from "@/components/FridaySignup";
import { localDateKey } from "@/components/EventCalendar";
import { detectWeeklyRecurrence } from "@/lib/events/recurrence";
import { orderDayEvents, pickHighlights } from "@/lib/events/feed-order";
import WeatherBanner from "@/components/WeatherBanner";
import { useAuth } from "@/lib/auth";
import { useSavedEventIds } from "@/lib/personalization";
import type { Event } from "@/lib/firestore";
import HomeSearch from "@/components/search/HomeSearch";
import { agendaFilterOptions, matchesAgendaFilter, type AgendaFilterKey } from "@/lib/events/agenda-filters";

export type SerializedHomeEvent = Pick<Event,
  "id" | "title" | "description" | "location" | "town" | "category" |
  "interestedCount" | "createdBy" | "imageUrl" | "status" | "availability" |
  "publicationStatus" | "freshnessStatus" | "isFree" | "costAmount" |
  "minAge" | "maxAge" | "sourceUrl"
> & {
  date: string;
  endDate: string | null;
  createdAt: string;
  lastVerifiedAt?: string;
};

const timestamp = (value: string | null | undefined) => value
  ? { toDate: () => new Date(value) } as Timestamp
  : null;

function hydrateEvent(event: SerializedHomeEvent): Event {
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    location: event.location,
    town: event.town,
    category: event.category,
    interestedCount: event.interestedCount,
    createdBy: event.createdBy,
    imageUrl: event.imageUrl,
    isFree: event.isFree,
    costAmount: event.costAmount,
    minAge: event.minAge,
    maxAge: event.maxAge,
    sourceUrl: event.sourceUrl,
    status: event.status,
    availability: event.availability,
    publicationStatus: event.publicationStatus,
    freshnessStatus: event.freshnessStatus,
    date: timestamp(event.date)!,
    endDate: timestamp(event.endDate),
    createdAt: timestamp(event.createdAt)!,
    ...(event.lastVerifiedAt ? { lastVerifiedAt: timestamp(event.lastVerifiedAt)! } : {}),
  };
}

function eventDate(event: Event) { return event.date.toDate(); }
function dateHeading(key: string) {
  return new Date(`${key}T12:00:00-04:00`).toLocaleDateString("en-US", {
    timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric",
  });
}

const SEARCH_STARTERS = ["Live music", "Rainy-day ideas for kids", "A low-key date night"];

/** Events shown per day before "Show more", so the week stays glanceable. */
const DAY_PREVIEW = 5;

export default function HomeContent({ initialEvents, weekLabel, weatherRange }: {
  initialEvents: SerializedHomeEvent[];
  /** Today in Eastern time, from the server, so the server and browser agree. */
  weekLabel: string;
  weatherRange: { startKey: string; endKey: string };
}) {
  const { user } = useAuth();
  const savedIds = useSavedEventIds(user?.uid);
  const events = useMemo(() => initialEvents.map(hydrateEvent), [initialEvents]);
  // The agenda's four days are fixed before filtering, so a filter narrows
  // what is shown on those days instead of reaching further into the week.
  const agendaGroups = useMemo(() => {
    const groups = new Map<string, Event[]>();
    for (const event of events) {
      const key = localDateKey(eventDate(event));
      groups.set(key, [...(groups.get(key) ?? []), event]);
    }
    return Array.from(groups.entries())
      .slice(0, 4)
      .map(([date, dayEvents]) => [date, orderDayEvents(dayEvents)] as const);
  }, [events]);
  const agendaEvents = useMemo(
    () => agendaGroups.flatMap(([, dayEvents]) => dayEvents),
    [agendaGroups]
  );
  const highlights = useMemo(() => pickHighlights(agendaEvents, 3), [agendaEvents]);
  const filterOptions = useMemo(
    () => agendaFilterOptions(agendaEvents),
    [agendaEvents]
  );
  const [filter, setFilter] = useState<AgendaFilterKey>("all");
  const [openDays, setOpenDays] = useState<ReadonlySet<string>>(() => new Set());
  const weekGroups = useMemo(
    () => agendaGroups
      .map(([date, dayEvents]) => [date, dayEvents.filter((event) => matchesAgendaFilter(event, filter))] as const)
      .filter(([, dayEvents]) => dayEvents.length > 0),
    [agendaGroups, filter]
  );
  const recurrenceLabels = useMemo(
    () => detectWeeklyRecurrence(events.map((event) => ({
      id: event.id,
      title: event.title,
      location: event.location,
      date: eventDate(event),
    }))),
    [events]
  );

  return <>
    <section className="home-hero">
      <img className="home-hero__art" src="/westfield-hero.webp" alt="Watercolor illustration of downtown Westfield" fetchPriority="high" />
      <div className="home-shell">
        <div className="home-hero__copy">
          <p className="dateline">Westfield + nearby · Week of {weekLabel}</p>
          <h1>This week around <em>Westfield</em></h1>
          <HomeSearch starters={SEARCH_STARTERS} />
        </div>
      </div>
    </section>

    {filter === "all" && highlights.length === 3 && (
      <section className="home-picks" aria-labelledby="picks-heading">
        <div className="home-shell">
          <div className="section-heading section-heading--picks">
            <h2 id="picks-heading">Three to try</h2>
            <Link href="/events">Full calendar <span aria-hidden="true">→</span></Link>
          </div>
          <div className="picks-grid">
            {highlights.map((event) => (
              <HighlightCard key={event.id} event={event} todayKey={weatherRange.startKey} />
            ))}
          </div>
          <div className="picks-friday-banner">
            <svg className="picks-friday-banner__icon" viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="4" width="20" height="16" rx="3" />
              <path d="m3 6 9 7 9-7" />
            </svg>
            <div className="picks-friday-banner__copy">
              <h3>Make weekend plans</h3>
              <p>One free email every Friday morning. Up to eight events.</p>
            </div>
            <Link href="/subscribe" className="picks-friday-banner__cta">
              Get the list <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </section>
    )}

    <section className="week-preview" aria-labelledby="week-heading"><div className="home-shell">
      <div className="section-heading"><h2 id="week-heading">More this week</h2>
        <Link href="/events">Full calendar <span aria-hidden="true">→</span></Link></div>
      {filterOptions.length > 1 && <div className="category-filters" role="group" aria-label="Filter this week">
        {filterOptions.map((option) => <button key={option.key} type="button" aria-pressed={filter === option.key} onClick={() => setFilter(option.key)}>{option.label}</button>)}
      </div>}
      <WeatherBanner startKey={weatherRange.startKey} endKey={weatherRange.endKey} />
      {weekGroups.length === 0 ? <div className="state-panel"><span className="state-panel__mark" aria-hidden="true">◇</span>
        <h3>{filter === "all" ? "No events listed this week" : "Nothing matches this filter this week"}</h3><p>See the full calendar for events later this month.</p><Link href="/events">Browse the calendar</Link></div>
      : <div className="agenda-groups">{weekGroups.map(([date, dayEvents]) => {
        const shown = openDays.has(date) ? dayEvents : dayEvents.slice(0, DAY_PREVIEW);
        const hidden = dayEvents.length - shown.length;
        return <section key={date} className="agenda-day" aria-labelledby={`day-${date}`}>
          <h3 id={`day-${date}`}>{dateHeading(date)}</h3>
          <div className="agenda-day__events">
            {shown.map((event) => <EventCard key={event.id} event={event} recurrenceLabel={recurrenceLabels.get(event.id)} saved={savedIds.has(event.id)} showDate={false} />)}
            {hidden > 0 && <button type="button" className="agenda-day__more" onClick={() => setOpenDays((open) => new Set(open).add(date))}>
              Show {hidden} more
            </button>}
          </div>
        </section>;
      })}</div>}
    </div></section>
    <section id="friday-list" className="friday-section" aria-labelledby="friday-heading"><div className="home-shell friday-strip">
      <div><p className="eyebrow">Friday email</p><h2 id="friday-heading">Plan your weekend.</h2><p>A short list of local events, every Friday morning. Free.</p></div><FridaySignup />
    </div></section>
  </>;
}
