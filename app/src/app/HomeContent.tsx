"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Timestamp } from "firebase/firestore";
import EventCard from "@/components/EventCard";
import HighlightCard from "@/components/HighlightCard";
import { FridaySignup } from "@/components/FridaySignup";
import { detectWeeklyRecurrence } from "@/lib/events/recurrence";
import { orderDayEvents, pickDayPreview, pickHighlights } from "@/lib/events/feed-order";
import {
  addCalendarDays,
  easternDateKey,
  isInWeekendWindow,
  resolveUpcomingWeekend,
} from "@/lib/events/weekend";
import WeatherBanner from "@/components/WeatherBanner";
import { useAuth } from "@/lib/auth";
import { useSavedEventIds } from "@/lib/personalization";
import type { Event } from "@/lib/firestore";
import HomeSearch from "@/components/search/HomeSearch";
import TownMenu from "@/components/TownMenu";
import {
  matchesAgendaFilter,
  splitAgendaFilterOptions,
  type AgendaFilterKey,
  type AgendaFilterOption,
} from "@/lib/events/agenda-filters";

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

type TimeScope = "week" | "weekend";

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
  return new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC", weekday: "long", month: "long", day: "numeric",
  });
}

function groupEventsByDay(events: Event[]): ReadonlyArray<readonly [string, Event[]]> {
  const groups = new Map<string, Event[]>();
  for (const event of events) {
    const key = easternDateKey(eventDate(event));
    groups.set(key, [...(groups.get(key) ?? []), event]);
  }
  return Array.from(groups.entries()).map(([date, dayEvents]) => [date, orderDayEvents(dayEvents)] as const);
}

function emptyFilterHeading(filter: AgendaFilterKey, timeScope: TimeScope): string {
  const period = timeScope === "weekend" ? "this weekend" : "this week";
  if (filter === "all") return `No events listed ${period}`;
  if (filter === "free") return `No free events ${period}`;
  if (filter === "kids") return `No Family & Kids events ${period}`;
  return `No events in ${filter.slice("town:".length)} ${period}`;
}

const SEARCH_STARTERS = [
  "Free fun for a 5-year-old",
  "Music in Scotch Plains",
  "A low-key Friday night",
];

/** Events shown per day before "Show more", so the week stays glanceable. */
const DAY_PREVIEW = 5;

export default function HomeContent({ initialEvents, weekLabel, weatherRange, nowIso }: {
  initialEvents: SerializedHomeEvent[];
  /** Today in Eastern time, from the server, so the server and browser agree. */
  weekLabel: string;
  weatherRange: { startKey: string; endKey: string };
  /** Server render timestamp so weekend window resolution matches SSR. */
  nowIso?: string;
}) {
  const { user } = useAuth();
  const savedIds = useSavedEventIds(user?.uid);
  const now = useMemo(() => (nowIso ? new Date(nowIso) : new Date()), [nowIso]);
  const events = useMemo(() => initialEvents.map(hydrateEvent), [initialEvents]);

  const resolvedWeekend = useMemo(
    () => resolveUpcomingWeekend(
      now,
      events.map((event) => ({
        date: eventDate(event),
        endDate: event.endDate?.toDate?.() ?? null,
      }))
    ),
    [events, now]
  );

  // Full upcoming week covers today through 6 days out (and always extends
  // through the upcoming weekend) so town pills and highlights include
  // Saturday-only towns even on Monday.
  const fullWeekGroups = useMemo(() => {
    const todayKey = weatherRange.startKey;
    const sevenDayEnd = addCalendarDays(todayKey, 6);
    const weekEndKey = resolvedWeekend.endKey > sevenDayEnd ? resolvedWeekend.endKey : sevenDayEnd;
    const weekEvents = events.filter((event) => {
      const key = easternDateKey(eventDate(event));
      return key >= todayKey && key <= weekEndKey;
    });
    return groupEventsByDay(weekEvents);
  }, [events, resolvedWeekend.endKey, weatherRange.startKey]);

  const fullWeekEvents = useMemo(
    () => fullWeekGroups.flatMap(([, dayEvents]) => dayEvents),
    [fullWeekGroups]
  );

  const weekendGroups = useMemo(() => {
    const matching = events.filter((event) => isInWeekendWindow(eventDate(event), resolvedWeekend));
    return groupEventsByDay(matching);
  }, [events, resolvedWeekend]);

  const highlights = useMemo(() => pickHighlights(fullWeekEvents, 3), [fullWeekEvents]);

  const [timeScope, setTimeScope] = useState<TimeScope>("week");
  const [filter, setFilter] = useState<AgendaFilterKey>("all");
  const [openDays, setOpenDays] = useState<ReadonlySet<string>>(() => new Set());

  const { primaryFilters, moreTownOptions, selectedOverflowTown } = useMemo(() => {
    const { primary, moreTowns } = splitAgendaFilterOptions(fullWeekEvents);
    const activeTown = filter.startsWith("town:") ? filter.slice("town:".length) : null;
    const isPrimary = filter === "all" || primary.some((option) => option.key === filter);
    const inOverflow = Boolean(
      activeTown && moreTowns.some((entry) => entry.town.toLowerCase() === activeTown.toLowerCase())
    );
    const nextPrimary: AgendaFilterOption[] = !isPrimary && !inOverflow
      ? [
          ...primary,
          {
            key: filter,
            label: filter === "free" ? "Free" : filter === "kids" ? "Family & Kids" : activeTown ?? filter,
          },
        ]
      : primary;
    return {
      primaryFilters: nextPrimary,
      moreTownOptions: moreTowns.map(({ town, count }) => ({ value: town, label: town, count })),
      selectedOverflowTown: inOverflow ? activeTown : null,
    };
  }, [fullWeekEvents, filter]);

  const visibleGroups = useMemo(() => {
    if (timeScope === "weekend") {
      return weekendGroups
        .map(([date, dayEvents]) => [date, dayEvents.filter((event) => matchesAgendaFilter(event, filter))] as const)
        .filter(([, dayEvents]) => dayEvents.length > 0);
    }
    // Keep the unfiltered default view to four days so the homepage stays
    // calm, while searching the full week whenever a quick filter is active.
    const sourceGroups = filter === "all" ? fullWeekGroups.slice(0, 4) : fullWeekGroups;
    return sourceGroups
      .map(([date, dayEvents]) => [date, dayEvents.filter((event) => matchesAgendaFilter(event, filter))] as const)
      .filter(([, dayEvents]) => dayEvents.length > 0);
  }, [filter, fullWeekGroups, timeScope, weekendGroups]);

  const activeWeatherRange = timeScope === "weekend"
    ? { startKey: resolvedWeekend.startKey, endKey: resolvedWeekend.endKey }
    : weatherRange;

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

    {highlights.length === 3 && (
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
      <div className="section-heading section-heading--week">
        <div className="section-heading__lead">
          <h2 id="week-heading">More this week</h2>
          <div className="time-scope-switch" role="group" aria-label="Time window">
            <button type="button" aria-pressed={timeScope === "week"} onClick={() => setTimeScope("week")}>All week</button>
            <button type="button" aria-pressed={timeScope === "weekend"} onClick={() => setTimeScope("weekend")}>Weekend</button>
          </div>
        </div>
        <Link href="/events">Full calendar <span aria-hidden="true">→</span></Link>
      </div>
      {(primaryFilters.length > 1 || moreTownOptions.length > 0) && (
        <div className="home-filter-row">
          <div className="category-filters" role="group" aria-label="Filter this week">
            {primaryFilters.map((option) => (
              <button
                key={option.key}
                type="button"
                aria-pressed={filter === option.key}
                onClick={() => setFilter(option.key)}
              >
                {option.label}
              </button>
            ))}
          </div>
          {moreTownOptions.length > 0 && (
            <TownMenu
              placeholder="More towns"
              allLabel="All towns"
              ariaLabel="More towns"
              value={selectedOverflowTown}
              options={moreTownOptions}
              onChange={(town) => setFilter(town ? `town:${town}` : "all")}
            />
          )}
        </div>
      )}
      <WeatherBanner startKey={activeWeatherRange.startKey} endKey={activeWeatherRange.endKey} />
      {visibleGroups.length === 0 ? <div className="state-panel"><span className="state-panel__mark" aria-hidden="true">◇</span>
        <h3>{emptyFilterHeading(filter, timeScope)}</h3>
        <p>{filter !== "all"
          ? timeScope === "weekend"
            ? `See everything happening ${resolvedWeekend.label}, or browse the full calendar.`
            : "See everything happening this week, or browse the full calendar."
          : "See the full calendar for events later this month."}</p>
        <div className="state-panel__actions">
          {filter !== "all" && (
            <button type="button" onClick={() => setFilter("all")}>
              {timeScope === "weekend" ? "Show all weekend events" : "Show all events"}
            </button>
          )}
          <Link href="/events" className={filter !== "all" ? "state-panel__secondary" : undefined}>Browse the calendar</Link>
        </div>
      </div>
      : <div className="agenda-groups">{visibleGroups.map(([date, dayEvents]) => {
        const shown = openDays.has(date)
          ? dayEvents
          : filter === "all"
            ? pickDayPreview(dayEvents, DAY_PREVIEW)
            : dayEvents.slice(0, DAY_PREVIEW);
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
