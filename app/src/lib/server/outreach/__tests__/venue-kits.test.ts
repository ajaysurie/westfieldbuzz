import { describe, expect, it } from "vitest";
import type { SearchableEvent } from "@/lib/search/event-retrieval";
import { buildVenueKits } from "@/lib/server/outreach/venue-kits";
import { venueForEvent } from "@/lib/server/outreach/venues";
import { publishedEvent, TEST_NOW } from "@/test-events";

const kitsFor = (events: SearchableEvent[]) =>
  buildVenueKits({ repository: { listPublishedEvents: async () => events }, now: TEST_NOW });

describe("venueForEvent", () => {
  it.each([
    ["a room, through its library", { location: "Hickok Room", sourceId: "summit-libcal" }, "Summit Free Public Library"],
    ["a street address, through its brewery", { location: "425 Springfield Avenue, Summit, NJ 07901", sourceId: "bull-n-bear-events" }, "Bull n Bear Brewery"],
    ["a stage, from any source", { location: "Hamilton Stage at UCPAC", sourceId: "curator" }, "Union County Performing Arts Center"],
    ["a venue we have no source for", { location: "Art Cafe", sourceId: "curator" }, "Art Cafe"],
  ])("names %s", (_label, event, name) => {
    expect(venueForEvent(publishedEvent(event))?.name).toBe(name);
  });

  it.each(["", "12 Elm St, Westfield", "Downtown Summit", "Township of Clark", "Online program", "Meeting Room", "Westfield"])(
    "does not guess from %j",
    (location) => expect(venueForEvent(publishedEvent({ location }))).toBeNull(),
  );
});

describe("buildVenueKits", () => {
  it("groups a venue's events into one kit awaiting approval, with tagged links", async () => {
    const { kits } = await kitsFor([
      publishedEvent({ id: "a", title: "Swan Lake", location: "UCPAC Main Stage" }),
      publishedEvent({ id: "b", title: "Batman in 35mm", location: "Hamilton Stage", date: "2026-12-22T05:00:00Z" }),
    ]);
    expect(kits).toHaveLength(1);
    const [kit] = kits;
    expect(kit).toMatchObject({ approval: "needs-approval", eventCount: 2 });
    const url = new URL(kit.shareUrl);
    expect(url.origin + url.pathname).toBe("https://www.westfieldbuzz.com/events/a");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      utm_source: "instagram", utm_medium: "social", utm_campaign: "venue-share", utm_content: "union-county-performing-arts-center",
    });
    expect(kit.facebookText).toContain("utm_source=facebook");
    expect(kit.note.body).toContain("utm_source=outreach");
    expect(kit.instagramText).toContain("Swan Lake, Sat, Dec 19 at 7:00 PM");
    // A midnight start means the source gave no time.
    expect(kit.instagramText).toContain("Batman in 35mm, Tue, Dec 22\n");
  });

  it("names a repeating event once", async () => {
    const show = { title: "Frozen", location: "CDC Theatre" };
    const { kits: [kit] } = await kitsFor([
      publishedEvent({ id: "fri", ...show }),
      publishedEvent({ id: "sat", ...show, date: "2026-12-21T00:00:00Z" }),
    ]);
    expect(kit.eventCount).toBe(2);
    expect(kit.events.map(({ id }) => id)).toEqual(["fri"]);
  });

  it("takes contacts from the registry and flags venues without one", async () => {
    const { kits } = await kitsFor([
      publishedEvent({ id: "a", title: "Pottery", location: "Fire Me Up! Studio" }),
      publishedEvent({ id: "b", title: "Watercolor", location: "Art Cafe", description: "Write to someone@example.com or @artcafe" }),
    ]);
    expect(kits.map((kit) => [kit.venue.name, kit.contact])).toEqual([
      ["Fire Me Up Studio", { status: "on-file", instagram: "firemeupstudio" }],
      ["Art Cafe", { status: "missing" }],
    ]);
    expect(JSON.stringify(kits[1])).not.toMatch(/someone@example\.com|@artcafe/);
  });

  it("skips cancelled and sold-out events", async () => {
    const location = "Art Cafe";
    const { kits } = await kitsFor([
      publishedEvent({ id: "cancelled", location, status: "cancelled" }),
      publishedEvent({ id: "sold-out", location, title: "Tea – SOLD OUT" }),
    ]);
    expect(kits).toEqual([]);
  });

  it("asks for fourteen Eastern days", async () => {
    let window: { from: Date; to: Date } | undefined;
    await buildVenueKits({ now: TEST_NOW, repository: { listPublishedEvents: async (asked) => { window = asked; return []; } } });
    expect(window?.from.toISOString()).toBe("2026-12-18T05:00:00.000Z");
    expect(window?.to.toISOString()).toBe("2027-01-02T04:59:59.999Z");
  });

  it("reports events with no clear venue instead of dropping them", async () => {
    const { kits, unmatched } = await kitsFor([publishedEvent({ id: "x", location: "Downtown Summit" })]);
    expect(kits).toEqual([]);
    expect(unmatched.map(({ id }) => id)).toEqual(["x"]);
  });
});
