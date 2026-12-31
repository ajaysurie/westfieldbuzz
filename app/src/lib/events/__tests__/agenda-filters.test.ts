import { describe, expect, it } from "vitest";
import {
  agendaFilterOptions,
  matchesAgendaFilter,
  splitAgendaFilterOptions,
  townOptions,
} from "@/lib/events/agenda-filters";

const events = [
  { town: "Westfield", category: "Music", isFree: true },
  { town: "Westfield", category: "Family & Kids", isFree: false },
  { town: "Summit", category: "Music", isFree: null },
];

describe("agenda filters", () => {
  it("offers free, kids, and towns by count", () => {
    expect(agendaFilterOptions(events).map((option) => option.key))
      .toEqual(["all", "free", "kids", "town:Westfield", "town:Summit"]);
  });

  it("lists Westfield first even when another town has more events", () => {
    const busySummit = [
      { town: "Summit", category: "Music", isFree: null },
      { town: "Summit", category: "Music", isFree: null },
      { town: "Westfield", category: "Music", isFree: null },
    ];
    expect(agendaFilterOptions(busySummit).map((option) => option.label))
      .toEqual(["Everything", "Westfield", "Summit"]);
  });

  it("names the kids filter like the category badge", () => {
    expect(agendaFilterOptions(events).find((option) => option.key === "kids")?.label).toBe("Family & Kids");
  });

  it("omits filters that match nothing and a lone town", () => {
    expect(agendaFilterOptions([{ town: "Westfield", category: "Music", isFree: null }]).map((option) => option.key))
      .toEqual(["all"]);
  });

  it("matches each filter", () => {
    expect(events.filter((event) => matchesAgendaFilter(event, "free"))).toHaveLength(1);
    expect(events.filter((event) => matchesAgendaFilter(event, "kids"))).toHaveLength(1);
    expect(events.filter((event) => matchesAgendaFilter(event, "town:summit"))).toHaveLength(1);
    expect(events.filter((event) => matchesAgendaFilter(event, "all"))).toHaveLength(3);
  });

  it("splits active towns into one clean core row plus overflow towns for the menu", () => {
    const busy = [
      { town: "Chatham", category: "Community", isFree: null },
      { town: "Chatham", category: "Community", isFree: null },
      { town: "Chatham", category: "Community", isFree: null },
      { town: "Millburn", category: "Community", isFree: null },
      { town: "Millburn", category: "Community", isFree: null },
      { town: "Berkeley Heights", category: "Community", isFree: null },
      { town: "Westfield", category: "Music", isFree: true },
      { town: "Scotch Plains", category: "Family & Kids", isFree: null },
      { town: "Cranford", category: "Community", isFree: null },
      { town: "Summit", category: "Arts & Culture", isFree: null },
      { town: "Fanwood", category: "Community", isFree: null },
      { town: "Rahway", category: "Entertainment", isFree: null },
    ];
    const split = splitAgendaFilterOptions(busy, 5);
    expect(split.primary.map((o) => o.label)).toEqual([
      "Everything",
      "Free",
      "Family & Kids",
      "Westfield",
      "Scotch Plains",
      "Cranford",
      "Summit",
      "Fanwood",
    ]);
    expect(split.moreTowns).toEqual([
      { town: "Chatham", count: 3 },
      { town: "Millburn", count: 2 },
      { town: "Berkeley Heights", count: 1 },
      { town: "Rahway", count: 1 },
    ]);
    expect(townOptions(busy)[0]).toEqual({ town: "Westfield", count: 1 });
  });
});
