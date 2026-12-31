import { describe, expect, it } from "vitest";
import { EVENT_SOURCES, mapCategory, sourceById } from "../source-registry";

describe("event source registry", () => {
  it("auto-approves additional first-party JSON-LD calendars", () => {
    expect(EVENT_SOURCES.length).toBeGreaterThan(9);
    expect(sourceById("reeves-reed-jsonld")).toMatchObject({
      type: "jsonld",
      autoApprove: true,
      expectedLayoutMarker: "application/ld+json",
    });
  });

  it("keeps the SOPAC index/detail source bounded and host-pinned", () => {
    expect(sourceById("sopac-jsonld-index")).toMatchObject({
      type: "jsonld-index",
      autoApprove: true,
      group: "nearby-venues",
      allowedHosts: ["sopacnow.org", "www.sopacnow.org"],
    });
  });

  it("auto-approves model-backed sources — the operator opted out of review", () => {
    expect(sourceById("nj-festival-orchestra-llm")).toMatchObject({
      type: "llm-extract",
      autoApprove: true,
    });
  });

  it("keeps session-backed Instagram sources host-pinned", () => {
    expect(sourceById("stage-house-instagram")).toMatchObject({
      type: "instagram-profile",
      autoApprove: true,
      group: "venue-search",
      allowedHosts: ["instagram.com", "www.instagram.com", "i.instagram.com"],
    });
  });

  it("leaves out Great Awakening Brewing, which is in Westfield, Massachusetts", () => {
    // Its Eventbrite listings are at 77 Mill Street, Westfield, MA 01085. The
    // source was added as a Westfield, NJ venue, and every event it brought in
    // was shown as a Westfield, NJ event.
    expect(sourceById("great-awakening-eventbrite")).toBeUndefined();
    expect(EVENT_SOURCES.some((source) => /great awakening/i.test(source.name))).toBe(false);
  });

  it("pins the Sept 2026 source-expansion sweep to their hosts and auto-approves", () => {
    const ids = [
      "ymca-westfield-llm",
      "ucnj-cultural-llm",
      "streetfairs-eventbrite",
      "cdc-theatre-llm",
      "wcp-theatre-llm",
      "vivid-stage-llm",
      "steeple-concerts-llm",
      "summit-film-society-llm",
    ];
    for (const id of ids) {
      const source = sourceById(id);
      expect(source).toBeDefined();
      expect(source!.autoApprove).toBe(true);
      expect(source!.allowedHosts.length).toBeGreaterThan(0);
      expect(source!.url).toMatch(/^https?:\/\//);
    }
    expect(sourceById("ymca-westfield-llm")).toMatchObject({
      type: "llm-extract",
      town: "Westfield",
      allowedHosts: ["westfieldynj.org", "www.westfieldynj.org"],
    });
    for (const id of ["streetfairs-eventbrite"]) {
      expect(sourceById(id)).toMatchObject({
        type: "eventbrite-organizer",
        autoApprove: true,
        group: "nearby-venues",
        allowedHosts: ["eventbrite.com", "www.eventbrite.com"],
        expectedLayoutMarker: '"upcomingEvents"',
      });
    }
  });

  it("reads Fanwood library and the Visual Arts Center from structured feeds", () => {
    expect(sourceById("fanwood-library-llm")).toBeUndefined();
    expect(sourceById("vacnj-llm")).toBeUndefined();
    expect(sourceById("fanwood-library-rss")).toMatchObject({
      type: "mylibrary-rss", town: "Fanwood", group: "core-libraries",
      url: "https://fanwoodlibrary.events.mylibrary.digital/rss", minimumExpectedEvents: 1,
    });
    expect(sourceById("vacnj-tribe")).toMatchObject({
      type: "wordpress-tribe-json", town: "Summit", group: "nearby-venues", minimumExpectedEvents: 0,
      url: "https://www.artcenternj.org/wp-json/tribe/events/v1/events",
    });
  });

  it.each([
    ["cranford-library-rss", "mylibrary-rss", "Cranford", "core-libraries", 1, "Community"],
    ["millburn-libcal", "libcal", "Millburn", "core-libraries", 1, "Community"],
    ["berkeley-heights-libcal", "libcal", "Berkeley Heights", "core-libraries", 1, "Community"],
    ["chatham-library-ical", "ical", "Chatham", "core-libraries", 1, "Community"],
    ["kean-stage-llm", "llm-extract", "Union", "nearby-venues", 0, "Entertainment"],
    ["watchung-arts-llm", "llm-extract", "Watchung", "nearby-venues", 0, "Arts & Culture"],
    ["summit-playhouse-llm", "llm-extract", "Summit", "nearby-venues", 0, "Entertainment"],
    ["liberty-hall-tribe", "wordpress-tribe-json", "Union", "nearby-venues", 0, "History"],
  ])("registers %s from the December 2026 coverage audit", (id, type, town, group, minimumExpectedEvents, category) => {
    const source = sourceById(id)!;
    expect(source).toMatchObject({ type, town, group, minimumExpectedEvents, autoApprove: true });
    expect(source.allowedHosts).toContain(new URL(source.url).hostname);
    expect(mapCategory([source.name])).toBe(category);
  });

  it("allows for Cranford library's 2.4 MB feed", () => {
    expect(sourceById("cranford-library-rss")!.maxResponseBytes).toBeGreaterThan(4_000_000);
  });

  it("does not report an empty winter town calendar as a failure", () => {
    expect(sourceById("westfield-gov-downtown")!.minimumExpectedEvents).toBe(0);
    expect(sourceById("westfield-gov-municipal")!.minimumExpectedEvents).toBe(0);
  });

  it("uses every ID once, and https for every source", () => {
    expect(new Set(EVENT_SOURCES.map((source) => source.id)).size).toBe(EVENT_SOURCES.length);
    expect(EVENT_SOURCES.filter((source) => !source.url.startsWith("https://"))).toEqual([]);
  });

  it("registers verified Scotch Plains sources across libraries, venues, and township search", () => {
    expect(sourceById("scotch-plains-library-rss")).toMatchObject({
      type: "mylibrary-rss",
      town: "Scotch Plains",
      group: "core-libraries",
      autoApprove: true,
      allowedHosts: ["scotlib.events.mylibrary.digital"],
    });
    expect(sourceById("fsp-ymca-ical")).toMatchObject({
      type: "ical",
      town: "Scotch Plains",
      group: "nearby-venues",
      autoApprove: true,
    });
    expect(sourceById("jcc-central-nj-llm")).toMatchObject({
      type: "llm-extract",
      town: "Scotch Plains",
      autoApprove: true,
    });
    expect(sourceById("shady-rest-ical")).toMatchObject({
      type: "ical",
      town: "Scotch Plains",
      autoApprove: true,
    });
    expect(sourceById("scotch-plains-llm-search")).toMatchObject({
      type: "llm-search",
      town: "Scotch Plains",
      group: "venue-search",
      autoApprove: true,
    });
  });
});
