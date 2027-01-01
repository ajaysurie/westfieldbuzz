"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import EventCalendar, { localDateKey, moveCalendarMonth } from "@/components/EventCalendar";
import DayEvents from "@/components/DayEvents";
import EventCard from "@/components/EventCard";
import TownMenu from "@/components/TownMenu";
import { getPublicEvents, type Event } from "@/lib/firestore";
import { townOptions } from "@/lib/events/agenda-filters";
import { EVENT_CATEGORIES, type EventCategory } from "@/lib/events/types";
import { AGENDA_MAX_DAYS, AGENDA_STEP_DAYS, publicEventQueryRange } from "@/lib/events/query-range";
import { detectWeeklyRecurrence, weeklyProgramIds } from "@/lib/events/recurrence";
import { orderDayEvents } from "@/lib/events/feed-order";
import { hasEnded } from "@/lib/events/upcoming";
import {
  addCalendarDays,
  easternDateKey,
  isInWeekendWindow,
  resolveUpcomingWeekend,
  weekendWindowForFridayKey,
} from "@/lib/events/weekend";
import { useAuth } from "@/lib/auth";
import { useSavedEventIds } from "@/lib/personalization";

type EventsView = "agenda" | "calendar" | "weekly";

function toDate(event: Event): Date {
  return event.date?.toDate
    ? event.date.toDate()
    : new Date(event.date as unknown as string);
}

function startOfToday(): Date {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
}

function readableDate(key: string): string {
  return new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

function weekdayOf(key: string): string {
  return new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "long",
  });
}

/** Monday is 0. */
function weekdayIndex(date: Date): number {
  return (new Date(`${easternDateKey(date)}T12:00:00Z`).getUTCDay() + 6) % 7;
}

function easternMinutes(date: Date): number {
  const [hour, minute] = date
    .toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" })
    .split(":")
    .map(Number);
  return hour * 60 + minute;
}

function monthFromParams(monthParam: string | null, dateParam: string | null) {
  const source = monthParam ?? dateParam?.slice(0, 7);
  if (source && /^\d{4}-\d{2}$/.test(source)) {
    const [year, month] = source.split("-").map(Number);
    if (month >= 1 && month <= 12) return { month: month - 1, year };
  }
  const today = new Date();
  return { month: today.getMonth(), year: today.getFullYear() };
}

function EventsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const weekendParam = searchParams.get("weekend");
  const weekendFridayKey = /^\d{4}-\d{2}-\d{2}$/.test(weekendParam ?? "") ? weekendParam : null;
  const isWeekendMode = weekendParam === "1" || Boolean(weekendFridayKey);
  const viewParam = searchParams.get("view");
  const view: EventsView = !isWeekendMode && (viewParam === "calendar" || viewParam === "weekly") ? viewParam : "agenda";
  const selectedDate = !isWeekendMode && view !== "weekly" && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.get("date") ?? "")
    ? searchParams.get("date")
    : null;
  const categoryParam = searchParams.get("category");
  const activeCategory = categoryParam && EVENT_CATEGORIES.includes(categoryParam as EventCategory)
    ? categoryParam as EventCategory
    : null;
  const townParam = searchParams.get("town")?.trim() || null;
  const activeTown = townParam && townParam.length <= 60 ? townParam : null;
  const visibleMonth = monthFromParams(searchParams.get("month"), selectedDate);

  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [agendaDays, setAgendaDays] = useState(AGENDA_STEP_DAYS);
  // "Show later events" adds to the list. Swapping the list for the loading
  // panel would drop the reader back at the top of the page.
  const extending = useRef(false);
  const [loadingLater, setLoadingLater] = useState(false);
  const latestLoad = useRef(0);
  const { user } = useAuth();
  const savedIds = useSavedEventIds(user?.uid);

  const updateParams = useCallback((changes: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams.toString());
    Object.entries(changes).forEach(([key, value]) => {
      if (value) next.set(key, value);
      else next.delete(key);
    });
    const query = next.toString();
    router.replace(query ? `/events?${query}` : "/events", { scroll: false });
  }, [router, searchParams]);

  const loadEvents = useCallback(async () => {
    if (extending.current) setLoadingLater(true);
    else setLoading(true);
    extending.current = false;
    // A slow answer for a view the reader has left must not replace this one.
    const load = ++latestLoad.current;
    setError(false);
    try {
      const range = weekendFridayKey
        ? (() => {
            const win = weekendWindowForFridayKey(weekendFridayKey);
            // The weekend after too, which shows what repeats weekly.
            return { from: win.from, to: new Date(win.to.getTime() + 7 * 86_400_000) };
          })()
        : publicEventQueryRange({
            view,
            month: visibleMonth.month,
            year: visibleMonth.year,
            selectedDate,
            agendaDays,
          });
      const listed = await getPublicEvents({ ...range, limit: 3000 });
      if (load === latestLoad.current) setEvents(listed);
    } catch {
      if (load === latestLoad.current) setError(true);
    } finally {
      if (load === latestLoad.current) {
        setLoading(false);
        setLoadingLater(false);
      }
    }
  }, [agendaDays, selectedDate, view, visibleMonth.month, visibleMonth.year, weekendFridayKey]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const publicEvents = useMemo(() => {
    const today = startOfToday();
    const now = new Date();
    return events
      .filter((event) => toDate(event) >= today && !hasEnded({
        date: toDate(event),
        endDate: event.endDate?.toDate?.() ?? null,
      }, now))
      .sort((left, right) => toDate(left).getTime() - toDate(right).getTime());
  }, [events]);

  const activeWeekend = useMemo(() => {
    if (weekendFridayKey) return weekendWindowForFridayKey(weekendFridayKey);
    return resolveUpcomingWeekend(
      new Date(),
      publicEvents.map((event) => ({
        date: toDate(event),
        endDate: event.endDate?.toDate?.() ?? null,
      }))
    );
  }, [publicEvents, weekendFridayKey]);

  // All loaded events, past ones included: last week's storytime is what shows
  // that today's repeats.
  const programInputs = useMemo(() => events.map((event) => ({ ...event, date: toDate(event) })), [events]);
  const recurrenceLabels = useMemo(() => detectWeeklyRecurrence(programInputs), [programInputs]);
  const weeklyIds = useMemo(() => weeklyProgramIds(programInputs), [programInputs]);

  /** Each weekly program once per weekday and start time, at its next date. */
  const weeklyPrograms = useMemo(() => {
    const seen = new Set<string>();
    return publicEvents.filter((event) => {
      if (!weeklyIds.has(event.id)) return false;
      const start = toDate(event);
      const key = [weekdayIndex(start), easternMinutes(start), event.title, event.location, event.town].join("|").toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [publicEvents, weeklyIds]);

  const categories = EVENT_CATEGORIES;

  const availableTowns = useMemo(() => {
    const towns = townOptions(view === "weekly" ? weeklyPrograms : publicEvents).map(({ town, count }) => ({
      value: town,
      label: town,
      count,
    }));
    if (activeTown && !towns.some((entry) => entry.value.toLowerCase() === activeTown.toLowerCase())) {
      return [...towns, { value: activeTown, label: activeTown, count: 0 }];
    }
    return towns;
  }, [activeTown, publicEvents, view, weeklyPrograms]);

  const matchesTown = useCallback(
    (event: Event) => !activeTown || (event.town ?? "").trim().toLowerCase() === activeTown.toLowerCase(),
    [activeTown],
  );

  const townScopedEvents = useMemo(
    () => publicEvents.filter((event) => {
      if (activeCategory && event.category !== activeCategory) return false;
      return matchesTown(event);
    }),
    [activeCategory, matchesTown, publicEvents],
  );

  const filteredEvents = useMemo(() => townScopedEvents.filter((event) => {
    if (isWeekendMode) return isInWeekendWindow(toDate(event), activeWeekend);
    const key = easternDateKey(toDate(event));
    if (selectedDate) return key === selectedDate;
    if (view === "calendar") {
      return toDate(event).getMonth() === visibleMonth.month &&
        toDate(event).getFullYear() === visibleMonth.year;
    }
    return true;
  }), [activeWeekend, isWeekendMode, selectedDate, townScopedEvents, view, visibleMonth.month, visibleMonth.year]);

  /** Weekly programs under their weekday, Monday first, in time order. */
  const weeklyGroups = useMemo(() => {
    const days = new Map<number, Event[]>();
    for (const event of weeklyPrograms) {
      if ((activeCategory && event.category !== activeCategory) || !matchesTown(event)) continue;
      const weekday = weekdayIndex(toDate(event));
      days.set(weekday, [...(days.get(weekday) ?? []), event]);
    }
    return [...days.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, programs]) => [
        `${weekdayOf(easternDateKey(toDate(programs[0])))}s`,
        [...programs].sort((a, b) => easternMinutes(toDate(a)) - easternMinutes(toDate(b))),
      ] as const);
  }, [activeCategory, matchesTown, weeklyPrograms]);
  const weeklyCount = weeklyGroups.reduce((total, [, programs]) => total + programs.length, 0);

  const agendaGroups = useMemo(() => {
    const groups = new Map<string, Event[]>();
    for (const event of filteredEvents) {
      const key = easternDateKey(toDate(event));
      groups.set(key, [...(groups.get(key) ?? []), event]);
    }
    return Array.from(groups.entries()).map(([date, dayEvents]) => [date, orderDayEvents(dayEvents)] as const);
  }, [filteredEvents]);

  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, index) => {
    const date = startOfToday();
    date.setDate(date.getDate() + index);
    return date;
  }), []);

  function setView(nextView: EventsView) {
    updateParams({
      view: nextView === "agenda" ? null : nextView,
      ...(nextView === "agenda" ? {} : { weekend: null }),
      ...(nextView === "weekly" || view === "weekly" ? { date: null, month: null } : {}),
    });
  }

  function changeMonth(month: number, year: number) {
    updateParams({ month: `${year}-${String(month + 1).padStart(2, "0")}`, date: null, weekend: null });
  }

  function moveFocus(direction: -1 | 1) {
    if (isWeekendMode) {
      const nextFriday = addCalendarDays(activeWeekend.startKey, direction * 7);
      updateParams({ weekend: nextFriday, date: null, month: null, view: null });
      return;
    }
    if (view === "calendar" && !selectedDate) {
      const next = moveCalendarMonth(visibleMonth.month, visibleMonth.year, direction);
      changeMonth(next.month, next.year);
      return;
    }
    const source = selectedDate ? new Date(`${selectedDate}T12:00:00`) : startOfToday();
    source.setDate(source.getDate() + direction);
    updateParams({ date: localDateKey(source), month: null, weekend: null });
  }

  function chooseToday() {
    const today = new Date();
    updateParams({ date: localDateKey(today), month: null, weekend: null });
  }

  function toggleWeekend() {
    if (isWeekendMode) {
      updateParams({ weekend: null });
      return;
    }
    updateParams({ weekend: "1", date: null, month: null, view: null });
  }

  const laterButton = view === "agenda" && !selectedDate && !isWeekendMode && (loadingLater || agendaDays < AGENDA_MAX_DAYS) && (
    <button
      type="button"
      className="agenda-day__more agenda-groups__later"
      disabled={loadingLater}
      onClick={() => {
        extending.current = true;
        setAgendaDays((days) => days + AGENDA_STEP_DAYS);
      }}
    >
      {loadingLater ? "Loading…" : "Show later events"}
    </button>
  );

  const hasFilters = Boolean(activeCategory || activeTown || selectedDate || isWeekendMode);

  const resultsHeadingBase = isWeekendMode
    ? weekendFridayKey
      ? `Weekend · ${activeWeekend.label}`
      : `${activeWeekend.isNextWeekend ? "Next weekend" : "This weekend"} · ${activeWeekend.label}`
    : selectedDate
      ? readableDate(selectedDate)
      : view === "calendar"
        ? "This month"
        : view === "weekly"
          ? "Weekly programs"
          : "Upcoming events";
  const resultsHeading = activeTown ? `${resultsHeadingBase} · ${activeTown}` : resultsHeadingBase;

  return (
    <>
      <header className="events-header">
        <div className="events-shell events-header__inner">
          <div>
            <p className="eyebrow">Events around town</p>
            <h1>Plan what&apos;s next.</h1>
            <p>Browse the local agenda or choose a day on the full calendar.</p>
          </div>
          <img src="/header-events.webp" alt="" aria-hidden="true" />
        </div>
      </header>

      <div className="events-shell events-workspace">
        <section className="events-toolbar" aria-label="Calendar controls">
          <div className="view-switch" role="group" aria-label="Event view">
            <button type="button" onClick={() => setView("agenda")} aria-pressed={view === "agenda"}>
              Agenda
            </button>
            <button type="button" onClick={() => setView("calendar")} aria-pressed={view === "calendar"}>
              Calendar
            </button>
            <button type="button" onClick={() => setView("weekly")} aria-pressed={view === "weekly"}>
              Weekly
            </button>
          </div>
          <div className="events-toolbar__controls">
            {!loading && availableTowns.length > 1 && (
              <TownMenu
                placeholder="All towns"
                allLabel="All towns"
                ariaLabel="Filter by town"
                value={activeTown}
                options={availableTowns}
                align="right"
                onChange={(town) => updateParams({ town })}
              />
            )}
            {view !== "weekly" && <div className="date-nav">
              <button
                type="button"
                onClick={() => moveFocus(-1)}
                aria-label={isWeekendMode ? "Previous weekend" : view === "calendar" ? "Previous month or day" : "Previous day"}
              >
                ←
              </button>
              <button type="button" onClick={chooseToday}>Today</button>
              <button type="button" onClick={toggleWeekend} aria-pressed={isWeekendMode}>Weekend</button>
              <button
                type="button"
                onClick={() => moveFocus(1)}
                aria-label={isWeekendMode ? "Next weekend" : view === "calendar" ? "Next month or day" : "Next day"}
              >
                →
              </button>
            </div>}
          </div>
        </section>

        {view !== "weekly" && <section className="week-strip" aria-label="Next seven days">
          {weekDays.map((day) => {
            const key = localDateKey(day);
            const isSelected = selectedDate === key;
            const count = townScopedEvents.filter((event) => easternDateKey(toDate(event)) === key).length;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={isSelected}
                onClick={() => updateParams({ date: isSelected ? null : key, month: null, weekend: null })}
              >
                <span>{day.toLocaleDateString("en-US", { weekday: "short" })}</span>
                <strong>{day.getDate()}</strong>
                {/* Only the loaded range is counted, so a zero may just mean "not loaded". */}
                <small>{!loading && count ? `${count} event${count === 1 ? "" : "s"}` : "\u00a0"}</small>
              </button>
            );
          })}
        </section>}

        {!loading && categories.length > 0 && (
          <section className="category-filters" aria-label="Filter by category">
            <button type="button" aria-pressed={!activeCategory} onClick={() => updateParams({ category: null })}>All events</button>
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                aria-pressed={activeCategory === category}
                onClick={() => updateParams({ category: activeCategory === category ? null : category })}
              >
                {category}
              </button>
            ))}
          </section>
        )}

        {view === "calendar" && !loading && !error && (
          <EventCalendar
            events={townScopedEvents}
            selectedDate={selectedDate}
            viewMonth={visibleMonth.month}
            viewYear={visibleMonth.year}
            onSelectDate={(date) => updateParams({ date: selectedDate === date ? null : date, month: null, weekend: null })}
            onMonthChange={changeMonth}
          />
        )}

        <section className="events-results" aria-labelledby="events-results-heading">
          <div className="events-results__heading">
            <h2 id="events-results-heading">{resultsHeading}</h2>
            {!loading && !error && <span>{view === "weekly"
              ? `${weeklyCount} program${weeklyCount === 1 ? "" : "s"}`
              : `${filteredEvents.length} event${filteredEvents.length === 1 ? "" : "s"}`}</span>}
          </div>

          {loading ? (
            <div className="state-panel" role="status" aria-live="polite">
              <span className="state-panel__mark" aria-hidden="true">•••</span>
              <h3>Loading events</h3>
            </div>
          ) : error ? (
            <div className="state-panel state-panel--error" role="alert">
              <span className="state-panel__mark" aria-hidden="true">!</span>
              <h3>The calendar didn&apos;t load</h3>
              <p>Check your connection and try again.</p>
              <button type="button" onClick={() => void loadEvents()}>Try again</button>
            </div>
          ) : publicEvents.length === 0 && !hasFilters ? (
            <div className="state-panel">
              <span className="state-panel__mark" aria-hidden="true">◇</span>
              <h3>Nothing listed yet</h3>
              <p>Events usually show up a few weeks ahead. Check back soon.</p>
              {laterButton && <div className="state-panel__actions">{laterButton}</div>}
            </div>
          ) : view === "weekly" && weeklyCount > 0 ? (
            <div className="agenda-groups">
              {weeklyGroups.map(([weekday, programs]) => (
                <section key={weekday} className="agenda-day" aria-labelledby={`weekly-${weekday}`}>
                  <h3 id={`weekly-${weekday}`}>{weekday}</h3>
                  <div className="agenda-day__events">
                    {programs.map((event) => (
                      <EventCard key={event.id} event={event} saved={savedIds.has(event.id)} />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : filteredEvents.length === 0 || view === "weekly" ? (
            <div className="state-panel">
              <span className="state-panel__mark" aria-hidden="true">◇</span>
              <h3>
                {isWeekendMode && activeCategory && activeTown
                  ? `No ${activeCategory} listings in ${activeTown} for ${activeWeekend.label}`
                  : isWeekendMode && activeTown
                    ? `No events in ${activeTown} for ${activeWeekend.label}`
                    : isWeekendMode && activeCategory
                      ? `No ${activeCategory} listings for ${activeWeekend.label}`
                      : isWeekendMode
                        ? `No events listed for ${activeWeekend.label}`
                        : selectedDate && activeTown
                          ? `No ${activeCategory ? `${activeCategory} ` : ""}events in ${activeTown} on ${readableDate(selectedDate)}`
                          : selectedDate && activeCategory
                            ? `No ${activeCategory} listings on ${readableDate(selectedDate)}`
                            : selectedDate
                              ? `No events on ${readableDate(selectedDate)}`
                              : view === "weekly"
                                ? `No weekly ${activeCategory ? `${activeCategory} ` : ""}programs${activeTown ? ` in ${activeTown}` : ""}`
                              : activeTown && activeCategory
                                ? `No ${activeCategory} listings in ${activeTown}`
                                : activeTown
                                  ? `No events listed in ${activeTown}`
                                  : activeCategory
                                    ? `No ${activeCategory} listings in this view`
                                    : "Nothing matches this view"}
              </h3>
              <p>
                {activeTown
                  ? "See everything across Westfield and nearby towns, or try another day."
                  : isWeekendMode && activeCategory
                    ? "See everything happening that weekend, or step to another weekend."
                    : selectedDate && activeCategory
                      ? `See what else is happening on ${weekdayOf(selectedDate)}, or pick another day.`
                      : "Try a different day or clear the filters."}
              </p>
              <div className="state-panel__actions">
                {laterButton}
                {activeTown && (
                  <button type="button" className={laterButton ? "state-panel__secondary" : undefined} onClick={() => updateParams({ town: null })}>
                    Show all towns
                  </button>
                )}
                {!activeTown && isWeekendMode && activeCategory && (
                  <button type="button" onClick={() => updateParams({ category: null })}>
                    Show all weekend events
                  </button>
                )}
                {!activeTown && selectedDate && activeCategory && (
                  <button type="button" onClick={() => updateParams({ category: null })}>
                    See all {weekdayOf(selectedDate)} events
                  </button>
                )}
                {hasFilters && (
                  <button
                    type="button"
                    className={(laterButton || activeTown || ((selectedDate || isWeekendMode) && activeCategory)) ? "state-panel__secondary" : undefined}
                    onClick={() => updateParams({ category: null, town: null, date: null, weekend: null })}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="agenda-groups">
              {agendaGroups.map(([date, dayEvents]) => (
                <section key={date} className={`agenda-day${selectedDate ? " agenda-day--single" : ""}`} aria-labelledby={selectedDate ? "events-results-heading" : `events-day-${date}`}>
                  {!selectedDate && <h3 id={`events-day-${date}`}>{readableDate(date)}</h3>}
                  <DayEvents events={dayEvents} weeklyIds={weeklyIds} recurrenceLabels={recurrenceLabels} savedIds={savedIds} />
                </section>
              ))}
              {laterButton}
            </div>
          )}
        </section>

        <p className="events-source-note">
          Every event links back to its source and shows when it was last checked. Looking for something specific? <Link href="/search">Describe it in a sentence.</Link>
        </p>
      </div>
    </>
  );
}

export default function EventsClient() {
  return (
    <Suspense fallback={<div className="events-shell state-panel" role="status">Loading calendar controls…</div>}>
      <EventsContent />
    </Suspense>
  );
}
