import { describe, expect, it } from "vitest";
import { easternMidnight, easternMidnightAfter } from "../eastern-day";

describe("easternMidnight", () => {
  it("finds the Eastern day even when UTC has already moved to the next one", () => {
    // 7:30 PM Eastern on Thursday, December 10 is 00:30 UTC on December 11.
    expect(easternMidnight(new Date("2026-12-11T00:30:00Z")).toISOString()).toBe("2026-12-10T05:00:00.000Z");
  });

  it("uses daylight time in summer", () => {
    expect(easternMidnight(new Date("2026-07-04T15:00:00Z")).toISOString()).toBe("2026-07-04T04:00:00.000Z");
  });

  it("stays on the right day when the clocks change", () => {
    expect(easternMidnight(new Date("2027-03-14T15:00:00Z")).toISOString()).toBe("2027-03-14T05:00:00.000Z");
    expect(easternMidnight(new Date("2027-11-07T15:00:00Z")).toISOString()).toBe("2027-11-07T04:00:00.000Z");
  });

  it("steps whole Eastern days forward", () => {
    expect(easternMidnightAfter(new Date("2026-12-11T00:30:00Z"), 9).toISOString()).toBe("2026-12-19T05:00:00.000Z");
  });
});
