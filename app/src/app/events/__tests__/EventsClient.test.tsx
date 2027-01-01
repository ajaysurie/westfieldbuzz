import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Event } from "@/lib/firestore";

const mocks = vi.hoisted(() => ({ params: "", replace: vi.fn(), getPublicEvents: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
  useSearchParams: () => new URLSearchParams(mocks.params),
}));
vi.mock("@/lib/firestore", () => ({ getPublicEvents: mocks.getPublicEvents }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/personalization", () => ({ useSavedEventIds: () => new Set() }));

import EventsClient from "../EventsClient";

const at = (iso: string) => ({ toDate: () => new Date(iso) });
const event = (id: string, title: string, iso: string, overrides = {}) => ({
  id, title, description: "", location: "Mountainside Public Library", town: "Mountainside",
  category: "Family & Kids", status: "scheduled", date: at(iso), endDate: null, ...overrides,
}) as unknown as Event;

const storytime = [
  event("s1", "Storytime", "2027-01-05T15:30:00Z"),
  event("s2", "Storytime", "2027-01-12T15:30:00Z"),
  event("late1", "Storytime", "2027-01-05T16:00:00Z"),
  event("late2", "Storytime", "2027-01-12T16:00:00Z"),
];
const concert = event("c", "Concert", "2027-01-06T00:00:00Z", { town: "Garwood", location: "Crossroads", category: "Music" });

function show(params: string) {
  mocks.params = params;
  return render(<EventsClient />);
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2027-01-01T15:00:00Z"), toFake: ["Date"] });
  mocks.replace.mockReset();
  mocks.getPublicEvents.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("weekly view", () => {
  it("lists each program once per start time, with its next date, and counts towns the same way", async () => {
    mocks.getPublicEvents.mockResolvedValue([...storytime, concert]);
    show("view=weekly");
    expect(await screen.findByText("2 programs")).toBeInTheDocument();
    const tuesdays = screen.getByRole("heading", { name: "Tuesdays" }).closest("section")!;
    expect(within(tuesdays).getByText("Tuesday, January 5 · 10:30 AM")).toBeInTheDocument();
    expect(within(tuesdays).getByText("Tuesday, January 5 · 11:00 AM")).toBeInTheDocument();
    expect(screen.queryByText("Concert")).toBeNull();
    // Garwood has an event but no weekly program, which leaves one town and no menu.
    expect(screen.queryByRole("button", { name: "Filter by town" })).toBeNull();
  });

  it("keeps two towns' programs apart when everything else matches", async () => {
    const online = ["Garwood", "Westfield"].flatMap((town) => ["05", "12"].map((day) =>
      event(`${town}${day}`, "Storytime", `2027-01-${day}T15:30:00Z`, { town, location: "Online", sourceUrl: "https://x.libcal.com/1" })));
    mocks.getPublicEvents.mockResolvedValue(online);
    show("view=weekly&town=Westfield");
    expect(await screen.findByText("1 program")).toBeInTheDocument();
  });

  it("drops a leftover date and month when the reader leaves it", async () => {
    mocks.getPublicEvents.mockResolvedValue(storytime);
    show("view=weekly&date=2027-01-15&month=2027-03&town=Mountainside");
    await screen.findByText("2 programs");
    fireEvent.click(screen.getByRole("button", { name: "Calendar" }));
    expect(mocks.replace).toHaveBeenCalledWith("/events?view=calendar&town=Mountainside", { scroll: false });
  });
});

describe("agenda", () => {
  it("offers later events when a filter matches nothing in the first month", async () => {
    const tasting = event("t", "Chocolate Tasting", "2027-02-06T19:00:00Z", { category: "Food & Drink" });
    mocks.getPublicEvents.mockResolvedValueOnce(storytime).mockResolvedValueOnce([...storytime, tasting]);
    show("category=Food+%26+Drink");
    fireEvent.click(await screen.findByRole("button", { name: "Show later events" }));
    expect(await screen.findByText("Chocolate Tasting")).toBeInTheDocument();
  });

  it("offers later events when the first month is empty, and says when it is loading", async () => {
    let finish!: (events: Event[]) => void;
    mocks.getPublicEvents
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    show("");
    fireEvent.click(await screen.findByRole("button", { name: "Show later events" }));
    await waitFor(() => expect(mocks.getPublicEvents).toHaveBeenCalledTimes(2));
    fireEvent.click(await screen.findByRole("button", { name: "Show later events" }));
    expect(await screen.findByRole("button", { name: "Loading…" })).toBeDisabled();
    await act(async () => { finish([]); });
    expect(screen.queryByRole("button", { name: /Loading|Show later/ })).toBeNull();
  });

  it("ignores a slow answer for a view the reader has left", async () => {
    let finishSlow!: (events: Event[]) => void;
    mocks.getPublicEvents
      .mockImplementationOnce(() => new Promise((resolve) => { finishSlow = resolve; }))
      .mockResolvedValueOnce(storytime);
    const view = show("");
    mocks.params = "view=weekly";
    view.rerender(<EventsClient />);
    await waitFor(() => expect(mocks.getPublicEvents).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("2 programs")).toBeInTheDocument();
    await act(async () => { finishSlow([concert]); });
    expect(screen.getByText("2 programs")).toBeInTheDocument();
  });
});
