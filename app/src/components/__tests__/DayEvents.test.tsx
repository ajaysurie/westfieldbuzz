import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import DayEvents from "../DayEvents";
import type { Event } from "@/lib/firestore";

afterEach(cleanup);

const event = (id: string, title: string) => ({
  id, title, description: "", location: "Library", town: "Westfield", category: "Community",
  date: { toDate: () => new Date("2027-01-05T15:30:00Z") }, endDate: null,
}) as unknown as Event;

const show = (events: Event[], weekly: string[], preview?: (events: Event[]) => Event[]) => render(
  <DayEvents events={events} weeklyIds={new Set(weekly)} recurrenceLabels={new Map()} savedIds={new Set()} preview={preview} />
);
const titles = () => screen.getAllByRole("link").map((link) => link.textContent);

describe("DayEvents", () => {
  const day = [event("w1", "Storytime"), event("o1", "Concert"), event("w2", "Lego Club"), event("o2", "Author Talk")];

  it("lists one-time events and opens weekly programs on request", () => {
    show(day, ["w1", "w2"]);
    expect(titles()).toEqual(["Concert", "Author Talk"]);
    fireEvent.click(screen.getByRole("button", { name: "2 weekly programs" }));
    expect(titles()).toEqual(["Concert", "Author Talk", "Storytime", "Lego Club"]);
    const toggle = screen.getByRole("button", { name: "Hide weekly programs" });
    expect(toggle.compareDocumentPosition(screen.getByRole("link", { name: "Storytime" }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(toggle);
    expect(titles()).toEqual(["Concert", "Author Talk"]);
  });

  it("keeps weekly programs in the open when the day has nothing else, or only one", () => {
    show([day[0], day[2]], ["w1", "w2"]);
    expect(titles()).toEqual(["Storytime", "Lego Club"]);
    cleanup();
    show([day[0], day[1]], ["w1"]);
    expect(titles()).toEqual(["Concert", "Storytime"]);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("counts only one-time events behind Show more", () => {
    show(day, ["w1", "w2"], (events) => events.slice(0, 1));
    fireEvent.click(screen.getByRole("button", { name: "Show 1 more" }));
    expect(titles()).toEqual(["Concert", "Author Talk"]);
  });
});
