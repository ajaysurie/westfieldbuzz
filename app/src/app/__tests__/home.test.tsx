import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HomeContent, { type SerializedHomeEvent } from "../HomeContent";
import { localDateKey } from "@/components/EventCalendar";

vi.mock("@/components/search/HomeSearch", () => ({
  default: ({ starters }: { starters: string[] }) => (
    <div data-testid="home-search">{starters.join(" | ")}</div>
  ),
}));
vi.mock("@/components/FridaySignup", () => ({ FridaySignup: () => <div>Signup</div> }));
vi.mock("@/components/WeatherBanner", () => ({
  default: ({ startKey, endKey }: { startKey: string; endKey: string }) => (
    <div data-testid="weather-banner">{`${startKey}..${endKey}`}</div>
  ),
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/personalization", () => ({ useSavedEventIds: () => new Set<string>() }));

afterEach(cleanup);

/** 17:00 UTC on an Eastern calendar day `days` from today: noon or 1 PM Eastern. */
function easternMiddayInDays(days: number): Date {
  const midday = new Date(`${localDateKey(new Date())}T17:00:00Z`);
  midday.setUTCDate(midday.getUTCDate() + days);
  return midday;
}

const event: SerializedHomeEvent = {
  id: "cold-load-event",
  title: "Library story time",
  description: "Stories for children",
  date: new Date(Date.now() + 60_000).toISOString(),
  endDate: null,
  location: "Westfield Memorial Library",
  town: "Westfield",
  category: "Family & Kids",
  interestedCount: 0,
  createdBy: "ingest",
  createdAt: new Date().toISOString(),
  publicationStatus: "published",
  freshnessStatus: "current",
};

describe("homepage agenda", () => {
  it("renders server-provided events on the initial render without a false empty state", () => {
    render(<HomeContent weekLabel="December 10, 2026" weatherRange={{ startKey: "2026-12-10", endKey: "2026-12-16" }} initialEvents={[event]} />);
    expect(screen.getByText("Library story time")).toBeInTheDocument();
    expect(screen.queryByText("No events listed this week")).not.toBeInTheDocument();
  });

  it("exposes towns from the full upcoming week even when the default preview caps at four days", () => {
    // Monday, Dec 14, 2026 at 10 AM Eastern.
    const mondayIso = "2026-12-14T15:00:00.000Z";
    const mk = (id: string, title: string, iso: string, town: string): SerializedHomeEvent => ({
      ...event,
      id,
      title,
      date: iso,
      town,
    });
    render(
      <HomeContent
        weekLabel="December 14, 2026"
        weatherRange={{ startKey: "2026-12-14", endKey: "2026-12-20" }}
        nowIso={mondayIso}
        initialEvents={[
          mk("mon", "Monday in Westfield", "2026-12-14T18:00:00Z", "Westfield"),
          mk("tue", "Tuesday in Cranford", "2026-12-15T18:00:00Z", "Cranford"),
          mk("wed", "Wednesday in Westfield", "2026-12-16T18:00:00Z", "Westfield"),
          mk("thu", "Thursday in Westfield", "2026-12-17T18:00:00Z", "Westfield"),
          mk("sat", "Saturday in Scotch Plains", "2026-12-19T18:00:00Z", "Scotch Plains"),
        ]}
      />
    );

    const agenda = screen.getByRole("region", { name: "More this week" });
    // Default unfiltered view shows the first four days, not Saturday.
    expect(within(agenda).queryByText("Saturday in Scotch Plains")).not.toBeInTheDocument();
    // Scotch Plains is still offered in the town pills because it occurs this week.
    fireEvent.click(within(agenda).getByRole("button", { name: "Scotch Plains" }));
    expect(within(agenda).getByText("Saturday in Scotch Plains")).toBeInTheDocument();
    expect(within(agenda).queryByText("Monday in Westfield")).not.toBeInTheDocument();
    // Three to try stays mounted so filtering does not cause a scroll jump.
    expect(screen.getByRole("heading", { name: "Three to try" })).toBeInTheDocument();
  });

  it("composes the All week | Weekend switch with town pills, updates weather, and handles empty weekend matches", () => {
    const mondayIso = "2026-12-14T15:00:00.000Z";
    const mk = (id: string, title: string, iso: string, town: string): SerializedHomeEvent => ({
      ...event,
      id,
      title,
      date: iso,
      town,
    });
    render(
      <HomeContent
        weekLabel="December 14, 2026"
        weatherRange={{ startKey: "2026-12-14", endKey: "2026-12-20" }}
        nowIso={mondayIso}
        initialEvents={[
          mk("mon", "Monday Craft", "2026-12-14T18:00:00Z", "Cranford"),
          mk("fri", "Friday Jazz", "2026-12-18T23:00:00Z", "Westfield"),
          mk("sat", "Saturday Storytime", "2026-12-19T15:00:00Z", "Scotch Plains"),
        ]}
      />
    );

    const agenda = screen.getByRole("region", { name: "More this week" });
    fireEvent.click(within(agenda).getByRole("button", { name: "Weekend" }));

    expect(within(agenda).getByText("Friday Jazz")).toBeInTheDocument();
    expect(within(agenda).getByText("Saturday Storytime")).toBeInTheDocument();
    expect(within(agenda).queryByText("Monday Craft")).not.toBeInTheDocument();
    expect(screen.getByTestId("weather-banner")).toHaveTextContent("2026-12-18..2026-12-20");

    // Compose Weekend + Scotch Plains.
    fireEvent.click(within(agenda).getByRole("button", { name: "Scotch Plains" }));
    expect(within(agenda).getByText("Saturday Storytime")).toBeInTheDocument();
    expect(within(agenda).queryByText("Friday Jazz")).not.toBeInTheDocument();

    // Preserves selected filter across Weekend when a town has weekday-only events.
    fireEvent.click(within(agenda).getByRole("button", { name: "Cranford" }));
    expect(within(agenda).getByText("No events in Cranford this weekend")).toBeInTheDocument();
    fireEvent.click(within(agenda).getByRole("button", { name: "Show all weekend events" }));
    expect(within(agenda).getByText("Friday Jazz")).toBeInTheDocument();
    expect(within(agenda).getByText("Saturday Storytime")).toBeInTheDocument();
  });

  it("shows five events a day and reveals the rest on request", () => {
    const midday = easternMiddayInDays(1);
    const todayKey = localDateKey(new Date());
    const busyDay = Array.from({ length: 7 }, (_, index): SerializedHomeEvent => ({
      ...event,
      id: `busy-${index}`,
      title: `Busy day event ${index + 1}`,
      date: new Date(midday.getTime() + index * 30 * 60_000).toISOString(),
    }));
    render(<HomeContent weekLabel="December 10, 2026" weatherRange={{ startKey: todayKey, endKey: localDateKey(easternMiddayInDays(6)) }} initialEvents={busyDay} />);

    const agenda = screen.getByRole("region", { name: "More this week" });
    expect(within(agenda).getByText("Busy day event 5")).toBeInTheDocument();
    expect(within(agenda).queryByText("Busy day event 6")).not.toBeInTheDocument();
    fireEvent.click(within(agenda).getByRole("button", { name: "Show 2 more" }));
    expect(within(agenda).getByText("Busy day event 7")).toBeInTheDocument();
    expect(within(agenda).queryByRole("button", { name: /Show \d+ more/ })).not.toBeInTheDocument();
  });

  it("leaves the date to the day heading", () => {
    const todayKey = localDateKey(new Date());
    render(<HomeContent weekLabel="December 10, 2026" weatherRange={{ startKey: todayKey, endKey: localDateKey(easternMiddayInDays(6)) }} initialEvents={[{ ...event, date: easternMiddayInDays(1).toISOString() }]} />);
    const when = document.querySelector(".event-card__when")?.textContent ?? "";
    expect(when).toMatch(/^\d{1,2}:\d{2} [AP]M$/);
  });

  it("uses straightforward newsletter copy and natural-language search starters", () => {
    render(<HomeContent weekLabel="December 10, 2026" weatherRange={{ startKey: "2026-12-10", endKey: "2026-12-16" }} initialEvents={[event]} />);
    expect(screen.getByText("Plan your weekend.")).toBeInTheDocument();
    expect(screen.queryByText(/calmer Friday ritual/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("home-search")).toHaveTextContent("Free fun for a 5-year-old | Music in Scotch Plains | A low-key Friday night");
  });

  it("tucks overflow towns into the More towns menu and filters when selected", () => {
    const mondayIso = "2026-12-14T15:00:00.000Z";
    const mk = (id: string, title: string, town: string): SerializedHomeEvent => ({
      ...event,
      id,
      title,
      date: "2026-12-14T18:00:00Z",
      town,
    });
    render(
      <HomeContent
        weekLabel="December 14, 2026"
        weatherRange={{ startKey: "2026-12-14", endKey: "2026-12-20" }}
        nowIso={mondayIso}
        initialEvents={[
          mk("t1", "Westfield Show", "Westfield"),
          mk("t2", "Scotch Plains Show", "Scotch Plains"),
          mk("t3", "Cranford Show", "Cranford"),
          mk("t4", "Summit Show", "Summit"),
          mk("t5", "Fanwood Show", "Fanwood"),
          mk("t6", "Chatham Show", "Chatham"),
          mk("t7", "Millburn Show", "Millburn"),
        ]}
      />
    );

    const agenda = screen.getByRole("region", { name: "More this week" });
    const moreTrigger = within(agenda).getByRole("button", { name: "More towns" });
    fireEvent.click(moreTrigger);
    fireEvent.click(within(agenda).getByRole("option", { name: /Chatham/i }));

    expect(within(agenda).getByText("Chatham Show")).toBeInTheDocument();
    expect(within(agenda).queryByText("Westfield Show")).not.toBeInTheDocument();
    expect(moreTrigger).toHaveTextContent("Chatham");
    expect(moreTrigger).toHaveAttribute("aria-pressed", "true");
  });
});
