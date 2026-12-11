import { describe, expect, it } from "vitest";
import { detectWeeklyRecurrence } from "../recurrence";

function storytime(id: string, iso: string) {
  return {
    id,
    title: "Preschool Storytime",
    location: "Westfield Memorial Library",
    date: new Date(iso),
  };
}

describe("detectWeeklyRecurrence", () => {
  it("labels occurrences sharing a weekday and start time", () => {
    // Two Tuesdays at 10:30 ET.
    const labels = detectWeeklyRecurrence([
      storytime("a", "2026-09-15T14:30:00Z"),
      storytime("b", "2026-09-22T14:30:00Z"),
      { id: "c", title: "One-off Concert", location: "Mindowaskin Park", date: new Date("2026-09-19T23:00:00Z") },
    ]);
    expect(labels.get("a")).toBe("Every Tuesday");
    expect(labels.get("b")).toBe("Every Tuesday");
    expect(labels.has("c")).toBe(false);
  });

  it("requires distinct days — same-day duplicates are not recurrence", () => {
    const labels = detectWeeklyRecurrence([
      storytime("a", "2026-09-15T14:30:00Z"),
      storytime("b", "2026-09-15T18:00:00Z"),
    ]);
    expect(labels.size).toBe(0);
  });

  it("names the other days instead of claiming weekly when weekdays differ", () => {
    // A Saturday and Sunday fair is not a weekly event.
    const labels = detectWeeklyRecurrence([
      { id: "sat", title: "Holiday Vendor Fair", location: "Mindowaskin Park", date: new Date("2026-12-12T17:00:00Z") },
      { id: "sun", title: "Holiday Vendor Fair", location: "Mindowaskin Park", date: new Date("2026-12-13T17:00:00Z") },
    ]);
    expect(labels.get("sat")).toBe("Also Sunday");
    expect(labels.get("sun")).toBe("Also Saturday");
  });

  it("does not say Also when the other day is in another week", () => {
    // Friday December 11 and Thursday December 17: "Also Thursday" would read as the 10th.
    const labels = detectWeeklyRecurrence([
      { id: "fri", title: "Lego Club", location: "Cranford Library", date: new Date("2026-12-11T21:00:00Z") },
      { id: "thu", title: "Lego Club", location: "Cranford Library", date: new Date("2026-12-17T21:00:00Z") },
    ]);
    expect(labels.get("fri")).toBe("Multiple days");
    expect(labels.get("thu")).toBe("Multiple days");
  });

  it("says multiple days when repeats on different weekdays span weeks", () => {
    const labels = detectWeeklyRecurrence([
      storytime("a", "2026-09-15T14:30:00Z"),
      storytime("b", "2026-09-25T14:30:00Z"),
    ]);
    expect(labels.get("a")).toBe("Multiple days");
    expect(labels.get("b")).toBe("Multiple days");
  });

  it("does not label repeats that drift beyond the time tolerance", () => {
    const labels = detectWeeklyRecurrence([
      storytime("a", "2026-09-15T14:30:00Z"),
      // Tuesday 8 PM ET, six hours later.
      storytime("b", "2026-09-23T00:00:00Z"),
    ]);
    expect(labels.size).toBe(0);
  });

  it("scopes labels to the matching weekday when a title recurs on two rhythms", () => {
    const labels = detectWeeklyRecurrence([
      storytime("a", "2026-09-15T14:30:00Z"),
      storytime("b", "2026-09-22T14:30:00Z"),
      storytime("c", "2026-09-17T14:30:00Z"),
      storytime("d", "2026-09-24T14:30:00Z"),
    ]);
    expect(labels.get("a")).toBe("Every Tuesday");
    expect(labels.get("c")).toBe("Every Thursday");
  });
});
