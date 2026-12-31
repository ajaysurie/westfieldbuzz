import { HOME_TOWN } from "@/lib/site";

/** Single-select quick filters for the homepage agenda. */
export type AgendaFilterKey = "all" | "free" | "kids" | `town:${string}`;

export interface AgendaFilterOption {
  key: AgendaFilterKey;
  label: string;
}

export interface TownFilterCount {
  town: string;
  count: number;
}

export interface SplitAgendaFilterOptions {
  /** Primary pills shown inline in a single calm row. */
  primary: AgendaFilterOption[];
  /** Overflow towns placed in the "More towns" popover. */
  moreTowns: TownFilterCount[];
}

interface FilterableEvent {
  town?: string;
  category: string;
  isFree?: boolean | null;
}

/** Immediate neighbors prioritized in the primary homepage town strip. */
const CORE_NEIGHBOR_TOWNS = [
  "scotch plains",
  "cranford",
  "summit",
  "fanwood",
  "garwood",
];

export function matchesAgendaFilter(event: FilterableEvent, key: AgendaFilterKey): boolean {
  if (key === "all") return true;
  if (key === "free") return event.isFree === true;
  if (key === "kids") return event.category === "Family & Kids";
  return (event.town ?? "").trim().toLowerCase() === key.slice("town:".length).toLowerCase();
}

/** Active towns ordered with Westfield first, then by event count and name. */
export function townOptions(events: Pick<FilterableEvent, "town">[]): TownFilterCount[] {
  const townCounts = new Map<string, number>();
  for (const event of events) {
    const town = event.town?.trim();
    if (town) townCounts.set(town, (townCounts.get(town) ?? 0) + 1);
  }
  const home = (town: string) => (town.toLowerCase() === HOME_TOWN.toLowerCase() ? 0 : 1);
  return [...townCounts.entries()]
    .sort((a, b) => home(a[0]) - home(b[0]) || b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([town, count]) => ({ town, count }));
}

/** Only offer filters that match something; the home town first, then towns by event count. */
export function agendaFilterOptions(events: FilterableEvent[]): AgendaFilterOption[] {
  const options: AgendaFilterOption[] = [{ key: "all", label: "Everything" }];
  if (events.some((event) => matchesAgendaFilter(event, "free"))) options.push({ key: "free", label: "Free" });
  if (events.some((event) => matchesAgendaFilter(event, "kids"))) options.push({ key: "kids", label: "Family & Kids" });
  const towns = townOptions(events);
  if (towns.length > 1) {
    for (const { town } of towns) options.push({ key: `town:${town}`, label: town });
  }
  return options;
}

/**
 * Splits homepage filter options into one clean inline pill row plus an
 * overflow list for outer-ring towns so the bar never wraps into multi-row clutter.
 */
export function splitAgendaFilterOptions(
  events: FilterableEvent[],
  maxPrimaryTowns = 5,
): SplitAgendaFilterOptions {
  const primary: AgendaFilterOption[] = [{ key: "all", label: "Everything" }];
  if (events.some((event) => matchesAgendaFilter(event, "free"))) primary.push({ key: "free", label: "Free" });
  if (events.some((event) => matchesAgendaFilter(event, "kids"))) primary.push({ key: "kids", label: "Family & Kids" });

  const towns = townOptions(events);
  if (towns.length <= 1) return { primary, moreTowns: [] };

  // Prioritize Westfield, then immediate neighbors, then remaining towns by count.
  const priority = (town: string) => {
    const lower = town.toLowerCase();
    if (lower === HOME_TOWN.toLowerCase()) return 0;
    const neighborIndex = CORE_NEIGHBOR_TOWNS.indexOf(lower);
    return neighborIndex >= 0 ? 1 + neighborIndex : 100;
  };
  const rankedForBar = [...towns].sort(
    (a, b) => priority(a.town) - priority(b.town) || b.count - a.count || a.town.localeCompare(b.town),
  );

  // Avoid a "More towns" popover with just a single orphan item.
  const inlineTowns = rankedForBar.length <= maxPrimaryTowns + 1
    ? rankedForBar
    : rankedForBar.slice(0, maxPrimaryTowns);
  const overflowTowns = rankedForBar.length <= maxPrimaryTowns + 1
    ? []
    : rankedForBar
        .slice(maxPrimaryTowns)
        .sort((a, b) => b.count - a.count || a.town.localeCompare(b.town));

  for (const { town } of inlineTowns) {
    primary.push({ key: `town:${town}`, label: town });
  }
  return { primary, moreTowns: overflowTowns };
}
