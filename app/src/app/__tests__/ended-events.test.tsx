import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Timestamp } from "firebase/firestore";
import type { Event } from "@/lib/firestore";

const listed = vi.hoisted(() => ({ events: [] as unknown[] }));

vi.mock("@/lib/firestore", () => ({ getPublicEvents: vi.fn(async () => listed.events) }));
vi.mock("@/components/WeatherBanner", () => ({ default: () => null }));
vi.mock("@/components/FridaySignup", () => ({ FridaySignup: () => null }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/personalization", () => ({ useSavedEventIds: () => new Set<string>() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(cleanup);

const at = (date: Date) => ({ toDate: () => date } as Timestamp);
const HOUR = 60 * 60 * 1000;

function listing(id: string, title: string, startsInHours: number, runsHours: number): Event {
  const start = new Date(Date.now() + startsInHours * HOUR);
  return {
    id,
    title,
    description: "",
    location: "Westfield Memorial Library",
    town: "Westfield",
    category: "Community",
    interestedCount: 0,
    createdBy: "ingest",
    createdAt: at(new Date()),
    date: at(start),
    endDate: at(new Date(start.getTime() + runsHours * HOUR)),
    publicationStatus: "published",
    status: "scheduled",
    availability: "available",
    freshnessStatus: "current",
    lastVerifiedAt: at(new Date()),
  } as Event;
}

function useListing() {
  listed.events = [
    listing("over", "Morning storytime that already ended", -3, 1),
    listing("later", "Evening concert still to come", 2, 2),
  ];
}

describe("home dateline", () => {
  it("names today's Eastern date even when the server clock is past midnight UTC", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 10 AM Eastern on Thursday, December 10; already December 10 in UTC too.
    vi.setSystemTime(new Date("2026-12-10T15:00:00Z"));
    listed.events = [];
    const { default: Home } = await import("../page");
    render(await Home());
    expect(screen.getByText(/Week of December 10, 2026/)).toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe("events that already ended", () => {
  it("are left off the home page by the server", async () => {
    useListing();
    const { default: Home } = await import("../page");
    render(await Home());
    expect(screen.getByText("Evening concert still to come")).toBeInTheDocument();
    expect(screen.queryByText("Morning storytime that already ended")).not.toBeInTheDocument();
  });

  it("are left off the weekend page", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // Pin to Saturday noon Eastern so relative mock events sit inside the weekend window every day of the week.
    vi.setSystemTime(new Date("2026-12-19T17:00:00Z"));
    try {
      useListing();
      const { default: WeekendPage } = await import("../weekend/page");
      render(<WeekendPage />);
      expect(await screen.findByText("Evening concert still to come")).toBeInTheDocument();
      expect(screen.queryByText("Morning storytime that already ended")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("are left off the calendar agenda", async () => {
    useListing();
    const { default: EventsClient } = await import("../events/EventsClient");
    render(<EventsClient />);
    expect(await screen.findByText("Evening concert still to come")).toBeInTheDocument();
    expect(screen.queryByText("Morning storytime that already ended")).not.toBeInTheDocument();
  });
});
