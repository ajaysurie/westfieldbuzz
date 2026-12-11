import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Timestamp } from "firebase/firestore";
import type { Event } from "@/lib/firestore";
import EventCard from "../EventCard";

afterEach(cleanup);

const timestamp = (date: string) => ({ toDate: () => new Date(date) } as Timestamp);

const event = (overrides: Partial<Event> = {}): Event => ({
  id: "evt-1",
  title: "Downtown Jazz Night",
  description: "Live jazz in the town center",
  date: timestamp("2026-08-21T23:00:00Z"),
  endDate: timestamp("2026-08-22T01:00:00Z"),
  location: "Town Center",
  town: "Westfield",
  category: "Arts & Culture",
  interestedCount: 0,
  createdBy: "admin",
  createdAt: timestamp("2026-08-01T10:00:00Z"),
  publicationStatus: "published",
  status: "scheduled",
  availability: "available",
  freshnessStatus: "current",
  lastVerifiedAt: timestamp("2026-08-19T14:00:00Z"),
  sourceUrl: "https://example.com/event",
  ...overrides,
});

describe("EventCard", () => {
  it("links the title and image to the canonical event route", () => {
    render(<EventCard event={event()} />);
    const links = screen.getAllByRole("link", { name: /Downtown Jazz Night|View Downtown Jazz Night/ });
    expect(links).toHaveLength(2);
    expect(links.every((link) => link.getAttribute("href") === "/events/evt-1")).toBe(true);
  });

  it("renders source-backed date, venue, category, and description", () => {
    render(<EventCard event={event()} />);
    expect(screen.getByText("Arts & Culture")).toBeInTheDocument();
    expect(screen.getByText("Friday, August 21 · 7:00 PM–9:00 PM")).toBeInTheDocument();
    expect(screen.getByText(/Town Center/)).toBeInTheDocument();
    expect(screen.getByText("Live jazz in the town center")).toBeInTheDocument();
  });

  it("leaves routine status and verification details to the event page", () => {
    render(<EventCard event={event()} />);
    expect(screen.queryByText("Scheduled")).not.toBeInTheDocument();
    expect(screen.queryByText(/Verified/)).not.toBeInTheDocument();
  });

  it("shows cancelled status before the detail action", () => {
    render(<EventCard event={event({ status: "cancelled" })} />);
    expect(screen.getByText("Cancelled")).toBeInTheDocument();
  });

  it("handles an event without an end time", () => {
    render(<EventCard event={event({ endDate: null })} />);
    expect(screen.getByText("Friday, August 21 · 7:00 PM")).toBeInTheDocument();
  });

  it("collapses a zero-length time range", () => {
    render(<EventCard event={event({ endDate: timestamp("2026-08-21T23:00:00Z") })} />);
    expect(screen.getByText("Friday, August 21 · 7:00 PM")).toBeInTheDocument();
  });

  it("shows the start time in place of a stock image when there is no photo", () => {
    const { container } = render(<EventCard event={event()} />);
    expect(container.querySelector(".event-card__time-tile")?.textContent).toBe("7:00 PM");
  });

  it("shows the start time instead of an empty tile when the photo fails", () => {
    const { container } = render(<EventCard event={event({ imageUrl: "https://cdn.example.com/broken.jpg" })} />);
    const photo = container.querySelector("img.event-card__photo");
    expect(photo).not.toBeNull();
    fireEvent.error(photo!);
    expect(container.querySelector("img.event-card__photo")).toBeNull();
    expect(container.querySelector(".event-card__time-tile")?.textContent).toBe("7:00 PM");
  });

  it("leaves the date to the day heading in grouped lists", () => {
    render(<EventCard event={event()} showDate={false} />);
    expect(screen.getByText("7:00 PM–9:00 PM")).toBeInTheDocument();
    expect(screen.queryByText(/Friday, August 21/)).not.toBeInTheDocument();
  });

  it("skips a description that only repeats the title", () => {
    render(<EventCard event={event({ title: "Frozen – A Sensory Friendly Movie Experience", description: "Frozen – A Sensory Friendly Movie…" })} />);
    expect(screen.queryByText("Frozen – A Sensory Friendly Movie…")).not.toBeInTheDocument();
  });

  it("does not repeat the town when the venue already names it", () => {
    render(<EventCard event={event({ location: "270 East Broad Street Westfield NJ 07090" })} />);
    expect(screen.getByText("270 East Broad Street Westfield NJ 07090").parentElement?.textContent)
      .toBe("270 East Broad Street Westfield NJ 07090");
  });
});
