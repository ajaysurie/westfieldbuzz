import { describe, expect, it } from "vitest";
import type { Timestamp } from "firebase/firestore";
import type { Event } from "@/lib/firestore";
import { dedupeDayEvents, effectiveAvailability, orderDayEvents, pickDayPreview, pickHighlights } from "../feed-order";
import { buildCalendar } from "../ical";

function ts(iso: string): Timestamp {
  return { toDate: () => new Date(iso) } as Timestamp;
}

function makeEvent(overrides: Partial<Event> & { id: string; title: string; iso: string }): Event {
  return {
    id: overrides.id,
    title: overrides.title,
    description: overrides.description ?? "Fun local event.",
    date: ts(overrides.iso),
    endDate: overrides.endDate ?? null,
    location: overrides.location ?? "Downtown Westfield",
    town: overrides.town ?? "Westfield",
    category: overrides.category ?? "Community",
    interestedCount: 0,
    createdBy: "ingest",
    createdAt: ts("2026-12-10T12:00:00Z"),
    publicationStatus: "published",
    freshnessStatus: "current",
    status: overrides.status,
    availability: overrides.availability,
    imageUrl: overrides.imageUrl,
    sourceUrl: overrides.sourceUrl,
  };
}

describe("feed-order", () => {
  it("infers sold-out and waitlist availability from organizer copy", () => {
    expect(effectiveAvailability({ title: "Holiday Concert (At Capacity)", description: "" })).toBe("sold-out");
    expect(effectiveAvailability({ title: "Dumplings & Snowflakes", description: "Waitlist only." })).toBe("waitlist");
    expect(effectiveAvailability({ title: "Open Mic", description: "Free entry." })).toBeUndefined();
  });

  it("deduplicates same-hour identical or prefix-duplicate listings and keeps the richer record", () => {
    const bare = makeEvent({ id: "dup-1", title: "4Ever Young Westfield Grand Opening!", iso: "2026-12-17T16:00:00Z", description: "" });
    const rich = makeEvent({
      id: "dup-2",
      title: "4Ever Young Westfield Grand Opening and Ribbon Cutting",
      iso: "2026-12-17T16:00:00Z",
      description: "Ribbon cutting at 231 East Broad.",
      imageUrl: "https://example.com/photo.jpg",
    });
    const deduped = dedupeDayEvents([bare, rich]);
    expect(deduped.map((e) => e.id)).toEqual(["dup-2"]);
  });

  it("demotes sold-out and waitlisted listings below attendable events on the same day", () => {
    const full = makeEvent({ id: "full", title: "Concert (At Capacity)", iso: "2026-12-13T18:00:00Z" });
    const wait = makeEvent({ id: "wait", title: "Craft", iso: "2026-12-13T19:00:00Z", availability: "waitlist" });
    const open = makeEvent({ id: "open", title: "Live Music", iso: "2026-12-13T20:00:00Z" });
    expect(orderDayEvents([full, wait, open]).map((e) => e.id)).toEqual(["open", "full", "wait"]);
  });

  it("picks three attendable highlights and excludes restricted events", () => {
    const events = [
      makeEvent({ id: "full", title: "Concert (At Capacity)", iso: "2026-12-13T18:00:00Z", category: "Music" }),
      makeEvent({ id: "lego", title: "Holiday LEGO", iso: "2026-12-15T22:00:00Z", category: "Family & Kids" }),
      makeEvent({ id: "music", title: "Side Buckle", iso: "2026-12-13T20:00:00Z", category: "Music" }),
      makeEvent({ id: "art", title: "Watercolor Workshop", iso: "2026-12-16T23:00:00Z", category: "Arts & Culture" }),
    ];
    const picks = pickHighlights(events, 3);
    expect(picks).toHaveLength(3);
    expect(picks.map((e) => e.id)).not.toContain("full");
  });

  it("nudges weekend and evening outings ahead of equivalent weekday morning picks", () => {
    const events = [
      makeEvent({ id: "tue-am", title: "Tuesday Morning Talk", iso: "2026-12-15T15:00:00Z", category: "Music", location: "Hall A", town: "Westfield" }),
      makeEvent({ id: "wed-am", title: "Wednesday Morning Reading", iso: "2026-12-16T15:00:00Z", category: "Arts & Culture", location: "Hall B", town: "Summit" }),
      makeEvent({ id: "thu-am", title: "Thursday Morning Craft", iso: "2026-12-17T15:00:00Z", category: "Family & Kids", location: "Hall C", town: "Cranford" }),
      makeEvent({ id: "sat-pm", title: "Saturday Night Jazz", iso: "2026-12-19T23:00:00Z", category: "Music", location: "Hall D", town: "Scotch Plains" }),
    ];
    const picks = pickHighlights(events, 3);
    expect(picks.map((e) => e.id)).toContain("sat-pm");
  });

  it("keeps Westfield and non-library events visible in the 5-event day preview instead of 5 morning library storytimes", () => {
    const day = [
      makeEvent({ id: "lib-chatham-1", title: "Baby Storytime", iso: "2027-01-05T14:30:00Z", town: "Chatham", location: "Library of the Chathams" }),
      makeEvent({ id: "lib-millburn-1", title: "Toddler Storytime", iso: "2027-01-05T14:45:00Z", town: "Millburn", location: "Millburn Free Public Library" }),
      makeEvent({ id: "lib-bh-1", title: "Preschool Crafts", iso: "2027-01-05T15:00:00Z", town: "Berkeley Heights", location: "Berkeley Heights Public Library" }),
      makeEvent({ id: "lib-summit-1", title: "Morning Bookworms", iso: "2027-01-05T15:15:00Z", town: "Summit", location: "Summit Free Public Library" }),
      makeEvent({ id: "lib-fanwood-1", title: "Drop-in Play", iso: "2027-01-05T15:30:00Z", town: "Fanwood", location: "Fanwood Memorial Library" }),
      makeEvent({ id: "westfield-concert", title: "Evening Jazz at St. Paul's", iso: "2027-01-06T00:00:00Z", town: "Westfield", location: "St. Paul's Episcopal Church", category: "Music" }),
      makeEvent({ id: "garwood-rock", title: "Crossroads Live Band", iso: "2027-01-06T01:00:00Z", town: "Garwood", location: "Crossroads", category: "Music" }),
    ];
    const preview = pickDayPreview(day, 5);
    expect(preview).toHaveLength(5);
    expect(preview.map((e) => e.id)).toContain("westfield-concert");
    expect(preview.map((e) => e.id)).toContain("garwood-rock");
    // Preview stays in chronological order.
    const times = preview.map((e) => e.date.toDate().getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });
});

describe("ical multi-day daily hours", () => {
  it("caps a multi-day daily-hours festival span to the start day's closing hour", () => {
    const ics = buildCalendar([
      {
        id: "fest",
        title: "Street Festival",
        description: "10 AM to 5 PM",
        start: new Date("2026-12-13T15:00:00Z"), // 10:00 AM EST
        end: new Date("2026-12-14T22:00:00Z"),   // next day 5:00 PM EST (31h span)
        location: "Downtown",
        town: "Westfield",
      },
    ]);
    expect(ics).toContain("DTSTART;TZID=America/New_York:20261213T100000");
    expect(ics).toContain("DTEND;TZID=America/New_York:20261213T170000");
  });
});
