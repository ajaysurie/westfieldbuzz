"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import CollectionLinks from "@/components/CollectionLinks";
import DayEvents from "@/components/DayEvents";
import WeatherBanner from "@/components/WeatherBanner";
import { FridaySignup } from "@/components/FridaySignup";
import { getPublicEvents, type Event } from "@/lib/firestore";
import { detectWeeklyRecurrence, weeklyProgramIds } from "@/lib/events/recurrence";
import { orderDayEvents } from "@/lib/events/feed-order";
import {
  easternDateKey,
  isInWeekendWindow,
  resolveUpcomingWeekend,
  weekendWindow,
  type WeekendWindow,
} from "@/lib/events/weekend";
import { hasEnded } from "@/lib/events/upcoming";
import { useAuth } from "@/lib/auth";
import { useSavedEventIds } from "@/lib/personalization";

function toDate(event: Event): Date {
  return event.date?.toDate
    ? event.date.toDate()
    : new Date(event.date as unknown as string);
}

function dayHeading(key: string): string {
  return new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

export default function WeekendPage() {
  const initialWindow = useMemo(() => weekendWindow(new Date(), 0), []);
  const nextWindow = useMemo(() => weekendWindow(new Date(), 1), []);
  const [activeWindow, setActiveWindow] = useState<WeekendWindow>(initialWindow);
  const [events, setEvents] = useState<Event[]>([]);
  // Both weekends, because one alone cannot show that a program repeats.
  const [loadedEvents, setLoadedEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const { user } = useAuth();
  const savedIds = useSavedEventIds(user?.uid);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const now = new Date();
      // Fetch through next weekend so Sunday evening rolls cleanly to next Fri–Sun.
      const listed = await getPublicEvents({ from: initialWindow.from, to: nextWindow.to, limit: 400 });
      const upcoming = listed.filter((event) => !hasEnded({
        date: toDate(event),
        endDate: event.endDate?.toDate?.() ?? null,
      }, now));
      const resolved = resolveUpcomingWeekend(
        now,
        upcoming.map((event) => ({
          date: toDate(event),
          endDate: event.endDate?.toDate?.() ?? null,
        }))
      );
      setActiveWindow(resolved);
      setLoadedEvents(listed);
      setEvents(upcoming.filter((event) => isInWeekendWindow(toDate(event), resolved)));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [initialWindow.from, nextWindow.to]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const dayGroups = useMemo(() => {
    const groups = new Map<string, Event[]>();
    for (const event of events) {
      const key = easternDateKey(toDate(event));
      groups.set(key, [...(groups.get(key) ?? []), event]);
    }
    return Array.from(groups.entries()).map(([date, dayEvents]) => [date, orderDayEvents(dayEvents)] as const);
  }, [events]);

  const programInputs = useMemo(
    () => loadedEvents.map((event) => ({ ...event, date: toDate(event) })),
    [loadedEvents]
  );
  const recurrenceLabels = useMemo(() => detectWeeklyRecurrence(programInputs), [programInputs]);
  const weeklyIds = useMemo(() => weeklyProgramIds(programInputs), [programInputs]);

  return (
    <>
      <header className="events-header">
        <div className="events-shell events-header__inner">
          <div>
            <p className="eyebrow">Westfield + nearby · {activeWindow.label}</p>
            <h1>
              {activeWindow.isNextWeekend ? (
                <>Next weekend <em>around town.</em></>
              ) : (
                <>This weekend <em>around town.</em></>
              )}
            </h1>
          </div>
          <img src="/header-events.webp" alt="" aria-hidden="true" />
        </div>
      </header>

      <div className="events-shell events-workspace">
        <WeatherBanner startKey={activeWindow.startKey} endKey={activeWindow.endKey} />

        <section className="events-results" aria-labelledby="weekend-results-heading">
          <div className="events-results__heading">
            <h2 id="weekend-results-heading">Friday to Sunday</h2>
            {!loading && !error && <span>{events.length} event{events.length === 1 ? "" : "s"}</span>}
          </div>

          {loading ? (
            <div className="state-panel" role="status" aria-live="polite">
              <span className="state-panel__mark" aria-hidden="true">•••</span>
              <h3>Loading the weekend</h3>
            </div>
          ) : error ? (
            <div className="state-panel state-panel--error" role="alert">
              <span className="state-panel__mark" aria-hidden="true">!</span>
              <h3>The weekend didn&apos;t load</h3>
              <p>Check your connection and try again.</p>
              <button type="button" onClick={() => void loadEvents()}>Try again</button>
            </div>
          ) : dayGroups.length === 0 ? (
            <div className="state-panel">
              <span className="state-panel__mark" aria-hidden="true">◇</span>
              <h3>Nothing listed for {activeWindow.label} yet</h3>
              <p>Events usually show up a few weeks ahead. The calendar goes further out.</p>
              <Link href="/events">Open the calendar</Link>
            </div>
          ) : (
            <div className="agenda-groups">
              {dayGroups.map(([date, dayEvents]) => (
                <section key={date} className="agenda-day" aria-labelledby={`weekend-day-${date}`}>
                  <h3 id={`weekend-day-${date}`}>{dayHeading(date)}</h3>
                  <DayEvents events={dayEvents} weeklyIds={weeklyIds} recurrenceLabels={recurrenceLabels} savedIds={savedIds} />
                </section>
              ))}
            </div>
          )}
        </section>

        <p className="events-source-note">
          Want more? <Link href="/events">Browse further ahead on the calendar</Link> or <Link href="/search">describe what you&apos;re in the mood for</Link>.
        </p>

        <CollectionLinks current="weekend" />

        <section className="friday-strip weekend-signup" aria-label="Friday email signup">
          <div><p className="eyebrow">Friday email</p><h2>Plan next weekend, too.</h2><p>A short list of local events, every Friday morning. Free.</p></div>
          <FridaySignup />
        </section>
      </div>
    </>
  );
}
