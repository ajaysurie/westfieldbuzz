import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HomeContent, { type SerializedHomeEvent } from "../HomeContent";
import { localDateKey } from "@/components/EventCalendar";

vi.mock("@/components/search/HomeSearch", () => ({ default: () => <div>Search</div> }));
vi.mock("@/components/FridaySignup", () => ({ FridaySignup: () => <div>Signup</div> }));
vi.mock("@/components/WeatherBanner", () => ({ default: () => null }));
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

  it("filters within the agenda's four days instead of reaching past them", () => {
    const day = (offset: number, overrides: Partial<SerializedHomeEvent>): SerializedHomeEvent => ({
      ...event,
      date: new Date(Date.now() + offset * 86_400_000 + 60_000).toISOString(),
      ...overrides,
    });
    render(<HomeContent weekLabel="December 10, 2026" weatherRange={{ startKey: "2026-12-10", endKey: "2026-12-16" }} initialEvents={[
      day(0, { id: "d0", title: "Day 0 in Westfield" }),
      day(1, { id: "d1", title: "Day 1 in Cranford", town: "Cranford" }),
      day(2, { id: "d2", title: "Day 2 in Westfield" }),
      day(3, { id: "d3", title: "Day 3 in Westfield" }),
      day(5, { id: "d5", title: "Day 5 in Summit", town: "Summit" }),
    ]} />);

    expect(screen.queryByText("Day 5 in Summit")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Summit" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cranford" }));
    expect(screen.getByText("Day 1 in Cranford")).toBeInTheDocument();
    expect(screen.queryByText("Day 0 in Westfield")).not.toBeInTheDocument();
    expect(screen.queryByText("Day 5 in Summit")).not.toBeInTheDocument();
  });

  it("shows five events a day and reveals the rest on request", () => {
    const midday = easternMiddayInDays(1);
    const busyDay = Array.from({ length: 7 }, (_, index): SerializedHomeEvent => ({
      ...event,
      id: `busy-${index}`,
      title: `Busy day event ${index + 1}`,
      date: new Date(midday.getTime() + index * 30 * 60_000).toISOString(),
    }));
    render(<HomeContent weekLabel="December 10, 2026" weatherRange={{ startKey: "2026-12-10", endKey: "2026-12-16" }} initialEvents={busyDay} />);

    expect(screen.getByText("Busy day event 5")).toBeInTheDocument();
    expect(screen.queryByText("Busy day event 6")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
    expect(screen.getByText("Busy day event 7")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Show \d+ more/ })).not.toBeInTheDocument();
  });

  it("leaves the date to the day heading", () => {
    render(<HomeContent weekLabel="December 10, 2026" weatherRange={{ startKey: "2026-12-10", endKey: "2026-12-16" }} initialEvents={[{ ...event, date: easternMiddayInDays(1).toISOString() }]} />);
    const when = document.querySelector(".event-card__when")?.textContent ?? "";
    expect(when).toMatch(/^\d{1,2}:\d{2} [AP]M$/);
  });

  it("uses straightforward newsletter copy", () => {
    render(<HomeContent weekLabel="December 10, 2026" weatherRange={{ startKey: "2026-12-10", endKey: "2026-12-16" }} initialEvents={[event]} />);
    expect(screen.getByText("Plan your weekend.")).toBeInTheDocument();
    expect(screen.queryByText(/calmer Friday ritual/i)).not.toBeInTheDocument();
  });
});
