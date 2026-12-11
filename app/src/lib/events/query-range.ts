export type EventQueryView = "agenda" | "calendar";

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
  now?: Date;
}): { from: Date; to: Date } {
  const today = startOfDay(input.now ?? new Date());
  if (input.view !== "calendar") {
    if (input.selectedDate) {
      const from = new Date(`${input.selectedDate}T00:00:00`);
      return { from, to: endOfLocalDay(from) };
    }
    const from = today;
    const to = new Date(from);
    to.setDate(to.getDate() + 90);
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
