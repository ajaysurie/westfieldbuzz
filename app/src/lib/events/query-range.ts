export type EventQueryView = "agenda" | "calendar" | "weekly";

/** How far the agenda reads at first, and how much "Show later events" adds. */
export const AGENDA_STEP_DAYS = 31;
export const AGENDA_MAX_DAYS = 93;
/** Enough weeks to tell a weekly program from a one-time event. */
const WEEKLY_DAYS = 27;

function startOfDay(date: Date): Date {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  return day;
}

function endOfLocalDay(date: Date): Date {
  const end = new Date(date);
  end.setHours(23, 59, 59, 999);
  return end;
}

export function publicEventQueryRange(input: {
  view: EventQueryView;
  month: number;
  year: number;
  selectedDate: string | null;
  agendaDays?: number;
  now?: Date;
}): { from: Date; to: Date } {
  const today = startOfDay(input.now ?? new Date());
  if (input.view !== "calendar") {
    if (input.selectedDate) {
      // A week either side, so a weekly program on the chosen day shows as one.
      const day = new Date(`${input.selectedDate}T00:00:00`);
      const from = new Date(day);
      from.setDate(from.getDate() - 7);
      const to = new Date(day);
      to.setDate(to.getDate() + 7);
      return { from, to: endOfLocalDay(to) };
    }
    const from = today;
    const to = new Date(from);
    to.setDate(to.getDate() + (input.view === "weekly" ? WEEKLY_DAYS : input.agendaDays ?? AGENDA_STEP_DAYS));
    return { from, to: endOfLocalDay(to) };
  }

  const first = new Date(input.year, input.month, 1);
  const gridStart = new Date(first);
  gridStart.setDate(gridStart.getDate() - gridStart.getDay());
  const to = new Date(gridStart);
  to.setDate(to.getDate() + 41);
  // The page drops days before today, and the query takes the earliest events
  // first. Starting at the grid's first Sunday let past events fill the limit,
  // so the current month rendered empty.
  const from = gridStart < today ? today : gridStart;
  return { from, to: endOfLocalDay(to) };
}
