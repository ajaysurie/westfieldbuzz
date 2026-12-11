import { describe, expect, it } from "vitest";
import { hasEnded } from "../upcoming";

// Thursday, December 10, 2026, 11:00 PM Eastern.
const lateThursday = new Date("2026-12-11T04:00:00Z");

describe("hasEnded", () => {
  it("drops an event once its end time has passed", () => {
    expect(hasEnded({
      date: new Date("2026-12-10T15:00:00Z"),
      endDate: new Date("2026-12-10T15:30:00Z"),
    }, lateThursday)).toBe(true);
  });

  it("keeps an event that is still going", () => {
    expect(hasEnded({
      date: new Date("2026-12-11T01:00:00Z"),
      endDate: new Date("2026-12-11T05:00:00Z"),
    }, lateThursday)).toBe(false);
  });

  it("gives an event with no end time five hours", () => {
    // Saturday noon fair whose listing gives only the start; it runs to 4 PM.
    const noon = new Date("2026-12-12T17:00:00Z");
    expect(hasEnded({ date: noon, endDate: null }, new Date("2026-12-12T21:30:00Z"))).toBe(false);
    expect(hasEnded({ date: noon, endDate: null }, new Date("2026-12-12T22:00:00Z"))).toBe(true);
  });

  it("treats an end time at or before the start as missing", () => {
    const fivePm = new Date("2026-12-10T22:00:00Z");
    expect(hasEnded({ date: fivePm, endDate: fivePm }, new Date("2026-12-10T23:00:00Z"))).toBe(false);
  });

  it("keeps a date-only listing up for the whole day", () => {
    const midnightEastern = new Date("2026-12-10T05:00:00Z");
    expect(hasEnded({ date: midnightEastern, endDate: null }, lateThursday)).toBe(false);
    expect(hasEnded({ date: midnightEastern, endDate: null }, new Date("2026-12-11T05:00:00Z"))).toBe(true);
  });

  it("keeps an all-day listing until 11:59 PM", () => {
    expect(hasEnded({
      date: new Date("2026-12-10T05:00:00Z"),
      endDate: new Date("2026-12-11T04:59:00Z"),
    }, lateThursday)).toBe(false);
  });
});
