"use client";

import { useState } from "react";
import EventCard from "@/components/EventCard";
import type { Event } from "@/lib/firestore";

interface DayEventsProps {
  /** One day's events, already ordered. */
  events: Event[];
  /** Ids of weekly programs, which fold behind the day's one-time events. */
  weeklyIds: ReadonlySet<string>;
  recurrenceLabels: ReadonlyMap<string, string>;
  savedIds: ReadonlySet<string>;
  /** Chooses the cards shown before "Show more". Omit to show every one. */
  preview?: (events: Event[]) => Event[];
}

/**
 * A day's list, one-time events first. Weekly storytimes and clubs outnumber
 * everything else on a weekday, so they wait behind one line. They stay in the
 * open when the day has nothing else, or only one of them.
 */
export default function DayEvents({ events, weeklyIds, recurrenceLabels, savedIds, preview }: DayEventsProps) {
  const [showAll, setShowAll] = useState(false);
  const [showWeekly, setShowWeekly] = useState(false);

  const oneTime = events.filter((event) => !weeklyIds.has(event.id));
  const weekly = events.filter((event) => weeklyIds.has(event.id));
  const folds = oneTime.length > 0 && weekly.length > 1;
  const listed = folds ? oneTime : [...oneTime, ...weekly];
  const shown = showAll || !preview ? listed : preview(listed);
  const hidden = listed.length - shown.length;

  const card = (event: Event) => (
    <EventCard
      key={event.id}
      event={event}
      recurrenceLabel={recurrenceLabels.get(event.id)}
      saved={savedIds.has(event.id)}
      showDate={false}
    />
  );

  return (
    <div className="agenda-day__events">
      {shown.map(card)}
      {(hidden > 0 || folds) && (
        <div className="agenda-day__actions">
          {hidden > 0 && (
            <button type="button" className="agenda-day__more" onClick={() => setShowAll(true)}>
              Show {hidden} more
            </button>
          )}
          {folds && (
            <button
              type="button"
              className="agenda-day__weekly"
              aria-expanded={showWeekly}
              onClick={() => setShowWeekly((open) => !open)}
            >
              {showWeekly ? "Hide weekly programs" : `${weekly.length} weekly programs`}
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
          )}
        </div>
      )}
      {/* After the button, so the next Tab lands on the first one. */}
      {folds && showWeekly && weekly.map(card)}
    </div>
  );
}
