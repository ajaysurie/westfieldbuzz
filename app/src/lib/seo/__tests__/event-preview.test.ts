import { describe, expect, it } from "vitest";
import { previewWhen } from "../event-preview";

describe("previewWhen", () => {
  it("shows the day and the time range", () => {
    expect(previewWhen({ date: "2026-12-12T18:00:00Z", endDate: "2026-12-12T21:00:00Z" }))
      .toBe("Saturday, December 12 · 1:00 PM–4:00 PM");
  });

  it("shows only the day for a listing with no time", () => {
    expect(previewWhen({ date: "2026-12-15T05:00:00Z", endDate: null })).toBe("Tuesday, December 15");
  });

  it("says All day for a midnight-to-11:59 PM listing", () => {
    expect(previewWhen({ date: "2026-12-15T05:00:00Z", endDate: "2026-12-16T04:59:00Z" }))
      .toBe("Tuesday, December 15 · All day");
  });
});
