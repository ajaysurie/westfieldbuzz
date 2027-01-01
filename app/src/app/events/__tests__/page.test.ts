import { describe, expect, it } from "vitest";
import { publicEventQueryRange } from "@/lib/events/query-range";

describe("event page query windows", () => {
  it("queries a week around the selected day, so its weekly programs are recognizable", () => {
    const range = publicEventQueryRange({
      view: "agenda",
      month: 0,
      year: 2026,
      selectedDate: "2027-02-14",
    });

    expect(range.from).toEqual(new Date(2027, 1, 7));
    expect(range.to).toEqual(new Date(2027, 1, 21, 23, 59, 59, 999));
  });

  it("reads the agenda a month at a time and the weekly view four weeks deep", () => {
    const base = { month: 0, year: 2027, selectedDate: null, now: new Date(2027, 0, 1, 9) };
    expect(publicEventQueryRange({ ...base, view: "agenda" }).to.toDateString()).toBe("Mon Feb 01 2027");
    expect(publicEventQueryRange({ ...base, view: "agenda", agendaDays: 62 }).to.toDateString()).toBe("Thu Mar 04 2027");
    expect(publicEventQueryRange({ ...base, view: "weekly" }).to.toDateString()).toBe("Thu Jan 28 2027");
  });

  it("queries the visible calendar month with six-week spillover", () => {
    const range = publicEventQueryRange({
      view: "calendar",
      month: 7,
      year: 2026,
      selectedDate: "2026-08-15",
      now: new Date(2026, 6, 1, 9),
    });

    expect(range.from).toEqual(new Date(2026, 6, 26));
    expect(range.to.getFullYear()).toBe(2026);
    expect(range.to.getMonth()).toBe(8);
    expect(range.to.getDate()).toBe(5);
  });

  it("starts the current month at today so past events cannot fill the limit", () => {
    const range = publicEventQueryRange({
      view: "calendar",
      month: 11,
      year: 2026,
      selectedDate: null,
      now: new Date(2026, 11, 10, 23),
    });

    expect(range.from).toEqual(new Date(2026, 11, 10));
    expect(range.to.getMonth()).toBe(0);
    expect(range.to.getDate()).toBe(9);
  });
});
