import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

// The LLM-backed adapters call the AI Gateway helper; tests answer for it.
const generateJson = vi.hoisted(() => vi.fn());
vi.mock("../../ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../ai")>()),
  generateJson,
}));
import {
  deduplicateObservations,
  fetchSourceEvents,
  humanVenue,
  parseICalPayload,
  parseJsonLdPayload,
  parseLibCalPayload,
  parseMecHtml,
  parseMyLibraryRssPayload,
  parseSquarespacePayload,
  parseTribePayload,
  stripHtml,
} from "../adapters";
import { sourceById } from "../source-registry";

// The Squarespace adapter outlived its registry entries (the venues it read
// moved to search-angle coverage), so its tests carry their own policy.
const SQUARESPACE_FIXTURE = {
  id: "squarespace-fixture",
  // The exact name matters: the assertion covers CATEGORY_MAP's
  // source-name lookup, which keeps this entry even without the source.
  name: "Rialto Center for Creativity",
  type: "squarespace-json",
  url: "https://venue.example.com/api/open/GetItemsByMonth?collectionId=abc",
  publicUrl: "https://venue.example.com/events",
  town: "Westfield",
  timezone: "America/New_York",
  autoApprove: false,
  group: "nearby-venues",
  allowedHosts: ["venue.example.com"],
  expectedContentTypes: ["application/json"],
  expectedLayoutMarker: "upcoming",
  minimumExpectedEvents: 0,
  missingGraceRuns: 2,
  timeoutMs: 12_000,
  maxResponseBytes: 2_000_000,
  anomalyFloorRatio: 0.25,
  freshnessThresholdHours: 36,
} as unknown as ReturnType<typeof source>;

import { makeIngestionWindow } from "../runner";

const fixtures = join(__dirname, "fixtures");
const window = makeIngestionWindow({
  fromLocalDate: "2026-08-01",
  toLocalDate: "2026-10-31",
});

function fixture(path: string): string {
  return readFileSync(join(fixtures, path), "utf8");
}

function source(id: string) {
  const value = sourceById(id);
  if (!value) throw new Error(`Missing test source: ${id}`);
  return value;
}

/** A feed whose UIDs identify its events, as iCal intends. */
const UID_ICAL = { ...source("westfield-schools-ical"), useStableContentId: undefined };

function calendar(...events: string[][]): string {
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0",
    ...events.flatMap((lines) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"]),
    "END:VCALENDAR",
  ].join("\r\n");
}

describe("approved source adapters", () => {
  it("replaces calendar URLs in venue fields with the official source name", () => {
    expect(humanVenue(
      "https://www.westfieldnj.gov/calendar.aspx?EID=123",
      "Westfield Municipal Events"
    )).toBe("Westfield Municipal Events");
    expect(humanVenue("Town Hall", "Westfield Municipal Events")).toBe("Town Hall");
  });

  it("parses the school iCal fixture with local time and attribution", () => {
    const parsed = parseICalPayload(
      UID_ICAL,
      fixture("ical/success.ics"),
      window
    );
    expect(parsed.layoutValid).toBe(true);
    expect(parsed.errors).toEqual([]);
    expect(parsed.events).toHaveLength(1);
    expect(parsed.events[0]).toMatchObject({
      sourceEventId: "school-123",
      town: "Westfield",
      title: "New Family Welcome",
    });
    expect(parsed.events[0].date.toISOString()).toBe("2026-08-22T14:00:00.000Z");
  });

  it("keeps a moved recurring override on its original slot and uses override facts", () => {
    const parsed = parseICalPayload(
      UID_ICAL,
      [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "BEGIN:VEVENT",
        "UID:series-1",
        "DTSTART:20260822T140000Z",
        "DTEND:20260822T150000Z",
        "RRULE:FREQ=WEEKLY;COUNT=2",
        "SUMMARY:Base story time",
        "DESCRIPTION:Base description",
        "LOCATION:Base library",
        "CATEGORIES:Family",
        "URL:https://example.com/base",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:series-1",
        "RECURRENCE-ID:20260829T140000Z",
        "DTSTART:20260829T160000Z",
        "DTEND:20260829T170000Z",
        "SUMMARY:Moved and cancelled story time",
        "DESCRIPTION:Override description",
        "LOCATION:Override library",
        "CATEGORIES:Music",
        "STATUS:CANCELLED",
        "URL:https://example.com/override",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n"),
      window
    );
    const moved = parsed.events.find((event) => event.title === "Moved and cancelled story time");
    const generated = parsed.events.find((event) => event.title === "Base story time");

    expect(generated).toMatchObject({
      sourceEventId: "series-1:2026-08-22T14:00:00.000Z",
      date: new Date("2026-08-22T14:00:00.000Z"),
      endDate: new Date("2026-08-22T15:00:00.000Z"),
    });
    expect(parsed.events.map((event) => event.date.toISOString()).sort()).toEqual([
      "2026-08-22T14:00:00.000Z",
      "2026-08-29T16:00:00.000Z",
    ]);

    expect(moved).toMatchObject({
      sourceEventId: "series-1:2026-08-29T14:00:00.000Z",
      sourceEventAliases: ["series-1:2026-08-29T16:00:00.000Z"],
      date: new Date("2026-08-29T16:00:00.000Z"),
      endDate: new Date("2026-08-29T17:00:00.000Z"),
      description: "Override description",
      location: "Override library",
      sourceUrl: "https://example.com/override",
      category: "Music",
      status: "cancelled",
    });
  });

  it("distinguishes an empty iCal from a broken envelope", () => {
    const policy = source("westfield-schools-ical");
    const empty = parseICalPayload(policy, fixture("ical/empty.ics"), window);
    const broken = parseICalPayload(policy, fixture("ical/layout-break.txt"), window);
    expect(empty).toMatchObject({ layoutValid: true, events: [] });
    expect(broken.layoutValid).toBe(false);
  });

  it("reports malformed iCal dates without publishing them", () => {
    const parsed = parseICalPayload(
      source("westfield-schools-ical"),
      fixture("ical/malformed-date.ics"),
      window
    );
    expect(parsed.events).toEqual([]);
    expect(parsed.errors.length).toBeGreaterThan(0);
  });

  it("parses Squarespace success and accepts a known empty collection", () => {
    const policy = SQUARESPACE_FIXTURE;
    const success = parseSquarespacePayload(
      policy,
      JSON.parse(fixture("squarespace/success.json")),
      window
    );
    const empty = parseSquarespacePayload(
      policy,
      JSON.parse(fixture("squarespace/empty.json")),
      window
    );
    expect(success.events[0]).toMatchObject({
      title: "Community Film Night",
      location: "Rialto Center",
      category: "Arts & Culture",
    });
    expect(empty).toMatchObject({ layoutValid: true, events: [], errors: [] });
  });

  it("fails Squarespace layout and malformed-date fixtures", () => {
    const policy = SQUARESPACE_FIXTURE;
    const layout = parseSquarespacePayload(
      policy,
      JSON.parse(fixture("squarespace/layout-break.json")),
      window
    );
    const malformed = parseSquarespacePayload(
      policy,
      JSON.parse(fixture("squarespace/malformed-date.json")),
      window
    );
    expect(layout.layoutValid).toBe(false);
    expect(malformed.errors).toHaveLength(1);
  });

  it("deduplicates a Squarespace duplicate fixture by source ID", () => {
    const policy = SQUARESPACE_FIXTURE;
    const parsed = parseSquarespacePayload(
      policy,
      JSON.parse(fixture("squarespace/duplicate.json")),
      window
    );
    const unique = deduplicateObservations(policy, parsed.events);
    expect(unique.events).toHaveLength(1);
    expect(unique.warnings[0]).toContain("duplicate source event ID");
  });

  it("parses MEC cards and detects empty, broken, malformed, and duplicate fixtures", () => {
    const policy = source("downtown-cranford-mec");
    const success = parseMecHtml(policy, fixture("mec/success.html"), window);
    const empty = parseMecHtml(policy, fixture("mec/empty.html"), window);
    const broken = parseMecHtml(policy, fixture("mec/layout-break.html"), window);
    const malformed = parseMecHtml(policy, fixture("mec/malformed-date.html"), window);
    const duplicates = parseMecHtml(policy, fixture("mec/duplicate.html"), window);
    expect(success.events[0]).toMatchObject({
      title: "Storytime with Fire & Police",
      location: "Downtown Gazebo",
      sourceEventId: "2839",
    });
    expect(success.events[0].date.toISOString()).toBe("2026-08-22T14:00:00.000Z");
    expect(empty).toMatchObject({ layoutValid: true, events: [] });
    expect(broken.layoutValid).toBe(false);
    expect(malformed.errors).toHaveLength(1);
    expect(deduplicateObservations(policy, duplicates.events).events).toHaveLength(1);
  });

  it("parses Tribe JSON and detects empty, broken, malformed, and duplicate fixtures", () => {
    const policy = source("ucpac-tribe");
    const success = parseTribePayload(
      policy,
      JSON.parse(fixture("tribe/success.json")),
      window
    );
    const empty = parseTribePayload(
      policy,
      JSON.parse(fixture("tribe/empty.json")),
      window
    );
    const broken = parseTribePayload(
      policy,
      JSON.parse(fixture("tribe/layout-break.json")),
      window
    );
    const malformed = parseTribePayload(
      policy,
      JSON.parse(fixture("tribe/malformed-date.json")),
      window
    );
    const duplicates = parseTribePayload(
      policy,
      JSON.parse(fixture("tribe/duplicate.json")),
      window
    );
    expect(success.events[0]).toMatchObject({
      title: "Summer Concert",
      location: "UCPAC Main Stage",
      town: "Rahway",
    });
    expect(empty).toMatchObject({ layoutValid: true, events: [] });
    expect(broken.layoutValid).toBe(false);
    expect(malformed.errors).toHaveLength(1);
    expect(deduplicateObservations(policy, duplicates.events).events).toHaveLength(1);
  });

  it("marks a layout break incomplete before reconciliation can age events", async () => {
    const policy = SQUARESPACE_FIXTURE;
    const result = await fetchSourceEvents({
      source: policy,
      window,
      fetchImpl: async () =>
        new Response(fixture("squarespace/layout-break.json"), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });
    expect(result.complete).toBe(false);
    expect(result.errors).toContain("Expected source layout marker was missing");
  });
});

describe("stripHtml", () => {
  it("drops script, style, noscript, svg, and comment bodies but keeps page text", () => {
    const html = `<head><STYLE type="text/css">.a > .b { color: red }</STYLE>
      <script>if (a < b) { document.write("<p>fake</p>"); }</script ></head>
      <!-- <p>old show</p> --><noscript><img src="x"></noscript>
      <h1>Winter Concert</h1><svg viewBox="0 0 1 1"><title>icon</title></svg><p>January 9, 7&nbsp;PM</p>`;
    expect(stripHtml(html)).toBe("Winter Concert January 9, 7 PM");
  });

  it("is not confused by comment markers in scripts or scripts in comments", () => {
    expect(stripHtml("<script>var a = '<!--';</script>Show one <!-- note -->Show two")).toBe("Show one Show two");
    expect(stripHtml("<!-- <script> -->Show one <script>x()</script>Show two")).toBe("Show one Show two");
  });

  it("gives the extractor the page text of a script-heavy site", async () => {
    generateJson.mockReset().mockResolvedValueOnce({ events: [] });
    await fetchSourceEvents({
      source: source("nj-festival-orchestra-llm"),
      window,
      fetchImpl: async () => new Response(
        `<html><script>${"var x = 1;".repeat(10_000)}</script><p>New Year Gala, January 2</p></html>`,
        { status: 200, headers: { "content-type": "text/html" } }
      ),
    });
    expect(generateJson.mock.calls[0][0].prompt).toContain("New Year Gala, January 2");
    expect(generateJson.mock.calls[0][0].prompt).not.toContain("var x");
  });
});

describe("iCal identity and links", () => {
  const concert = (uid: string) => [
    `UID:${uid}`, "DTSTART:20260912T230000Z", "DTEND:20260913T000000Z",
    "SUMMARY:District  Band Night", "LOCATION:WHS Auditorium",
  ];

  it("keeps one ID for an event whose feed changes its UID on every request", () => {
    const [first, second] = ["e29bbec2-56b4-43c5-8035-f46d1b698854", "ab24d0dd-0630-44ab-b35c-c49bb8c4432d"]
      .map((uid) => parseICalPayload(source("westfield-schools-ical"), calendar(concert(uid)), window).events[0]);
    expect(first.sourceEventId).toBe("content:2026-09-12T23:00:00.000Z:district band night:whs auditorium");
    expect(second.sourceEventId).toBe(first.sourceEventId);
    expect(parseICalPayload(UID_ICAL, calendar(concert("uid-1")), window).events[0].sourceEventId).toBe("uid-1");
  });

  it("dates an all-day event in the source's time zone wherever the crawler runs", () => {
    const feed = calendar(["UID:a", "DTSTART;VALUE=DATE:20260912", "DTEND;VALUE=DATE:20260913", "SUMMARY:Fall Fair"]);
    const zone = process.env.TZ;
    try {
      for (const host of ["UTC", "America/New_York", "Asia/Tokyo"]) {
        process.env.TZ = host;
        expect(new Date("2026-09-12T12:00:00Z").getHours(), host).toBe({ UTC: 12, "America/New_York": 8, "Asia/Tokyo": 21 }[host]);
        expect(parseICalPayload(source("westfield-schools-ical"), feed, window).events[0], host).toMatchObject({
          date: new Date("2026-09-12T04:00:00.000Z"),
          endDate: new Date("2026-09-13T04:00:00.000Z"),
          sourceEventId: "content:2026-09-12T04:00:00.000Z:fall fair:westfield public schools",
        });
      }
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it("links a CivicPlus event to its own page, not the feed address", () => {
    const event = (description: string, url?: string) => parseICalPayload(
      source("cranford-community-ical"),
      calendar([
        "UID:525", "DTSTART:20260912T140000Z", "SUMMARY:Day of Service", `DESCRIPTION:${description}`,
        ...(url ? [`URL:${url}`] : []),
      ]),
      window
    ).events[0].sourceUrl;
    const feed = "/common/modules/iCalendar/iCalendar.aspx?feed=calendar&catID=27";
    const page = "https://www.cranfordnj.org/calendar.aspx?EID=525";
    expect(event(` ${page}`, feed)).toBe(page);
    expect(event(` ${page}`)).toBe(page);
    expect(event("No link here", feed)).toBe("https://www.cranfordnj.org/calendar.aspx");
    expect(event(` ${page}`, "/calendar.aspx?EID=9")).toBe("https://www.cranfordnj.org/calendar.aspx?EID=9");
    expect(event(` ${page}`, "https://example.com/event")).toBe("https://example.com/event");
  });

  it("skips virtual and residents-only programs in library feeds only", () => {
    const feed = calendar(
      ["UID:1", "DTSTART:20260912T140000Z", "SUMMARY:Virtual Author Talk", "LOCATION:US"],
      ["UID:2", "DTSTART:20260912T150000Z", "SUMMARY:Chess Group",
        "DESCRIPTION:Registration is limited to Chatham Borough and Chatham Township residents only."],
      ["UID:3", "DTSTART:20260912T160000Z", "SUMMARY:Library Chef", "DESCRIPTION:FREE with your library card."],
    );
    const titles = (id: string) => parseICalPayload(source(id), feed, window).events.map((event) => event.title);
    expect(titles("chatham-library-ical")).toEqual(["Library Chef"]);
    expect(titles("fsp-ymca-ical")).toHaveLength(3);
  });
});

describe("jsonld-index adapter", () => {
  const policy = () => source("sopac-jsonld-index");

  function detailPage(name: string, start: string): string {
    return `<html><head><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Event",
      name,
      startDate: start,
      url: `https://www.sopacnow.org/events/${name.toLowerCase().replace(/\s+/g, "-")}/`,
      location: { "@type": "Place", name: "SOPAC", address: "One SOPAC Way, South Orange, NJ" },
    })}</script></head><body>detail</body></html>`;
  }

  function routingFetch(pages: Record<string, string | Response>) {
    const fetched: string[] = [];
    const impl = async (url: string | URL | Request) => {
      const key = String(url);
      fetched.push(key);
      const page = pages[key];
      if (page instanceof Response) return page;
      if (page === undefined) {
        return new Response("not found", { status: 404 });
      }
      return new Response(page, {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    };
    return { impl: impl as typeof fetch, fetched };
  }

  it("follows index links to detail pages and parses their JSON-LD events", async () => {
    const index = `<html><body>
      <a href="/events/show-one/">One</a>
      <a href="https://www.sopacnow.org/events/show-two/">Two</a>
      <a href="/events/show-one/#tickets">dup</a>
      <a href="/about/">not an event</a>
      <a href="https://evil.example.com/events/pwned/">offsite</a>
    </body></html>`;
    const { impl, fetched } = routingFetch({
      "https://www.sopacnow.org/events/": index,
      "https://www.sopacnow.org/events/show-one/": detailPage("Show One", "2026-09-20T19:30:00-04:00"),
      "https://www.sopacnow.org/events/show-two/": detailPage("Show Two", "2026-09-27T20:00:00-04:00"),
    });
    const result = await fetchSourceEvents({ source: policy(), window, fetchImpl: impl });
    expect(result.errors).toEqual([]);
    expect(result.complete).toBe(true);
    expect(result.events).toHaveLength(2);
    expect(result.events.map((e) => e.title).sort()).toEqual(["Show One", "Show Two"]);
    expect(result.events[0]).toMatchObject({
      town: "South Orange",
      sourceId: "sopac-jsonld-index",
      category: "Entertainment",
    });
    // The duplicate href and the off-site/non-matching links were never fetched.
    expect(fetched).toEqual([
      "https://www.sopacnow.org/events/",
      "https://www.sopacnow.org/events/show-one/",
      "https://www.sopacnow.org/events/show-two/",
    ]);
  });

  it("marks an index with no matching links incomplete so events are not aged", async () => {
    const { impl } = routingFetch({
      "https://www.sopacnow.org/events/": "<html><body>no links</body></html>",
    });
    const result = await fetchSourceEvents({ source: policy(), window, fetchImpl: impl });
    expect(result.complete).toBe(false);
    expect(result.errors).toContain("Expected source layout marker was missing");
    expect(result.errors.some((e) => e.includes("no detail pages"))).toBe(true);
  });

  it("fails closed when the configured layout marker is absent", async () => {
    const marked = { ...policy(), expectedLayoutMarker: "mc_event_listing" };
    const { impl } = routingFetch({
      "https://www.sopacnow.org/events/": `<html><body><a href="/events/show-one/">One</a></body></html>`,
      "https://www.sopacnow.org/events/show-one/": detailPage("Show One", "2026-09-20T19:30:00-04:00"),
    });
    const result = await fetchSourceEvents({ source: marked, window, fetchImpl: impl });
    expect(result.complete).toBe(false);
    expect(result.errors).toContain("Expected source layout marker was missing");
  });

  it("keeps good detail pages when a sibling detail fetch fails", async () => {
    const index = `<html><body>
      <a href="/events/show-one/">One</a>
      <a href="/events/broken/">Broken</a>
    </body></html>`;
    const { impl } = routingFetch({
      "https://www.sopacnow.org/events/": index,
      "https://www.sopacnow.org/events/show-one/": detailPage("Show One", "2026-09-20T19:30:00-04:00"),
      "https://www.sopacnow.org/events/broken/": new Response("oops", { status: 500 }),
    });
    const result = await fetchSourceEvents({ source: policy(), window, fetchImpl: impl });
    expect(result.complete).toBe(false);
    expect(result.events).toHaveLength(1);
    expect(result.errors.some((e) => e.includes("/events/broken/"))).toBe(true);
  }, 15_000);

  it("caps the detail crawl at maxDetailPages with a warning", async () => {
    const capped = { ...policy(), maxDetailPages: 1 };
    const index = `<html><body>
      <a href="/events/show-one/">One</a>
      <a href="/events/show-two/">Two</a>
    </body></html>`;
    const { impl, fetched } = routingFetch({
      "https://www.sopacnow.org/events/": index,
      "https://www.sopacnow.org/events/show-one/": detailPage("Show One", "2026-09-20T19:30:00-04:00"),
      "https://www.sopacnow.org/events/show-two/": detailPage("Show Two", "2026-09-27T20:00:00-04:00"),
    });
    const result = await fetchSourceEvents({ source: capped, window, fetchImpl: impl });
    expect(result.events).toHaveLength(1);
    expect(fetched).toHaveLength(2);
    expect(result.warnings.some((w) => w.includes("capped at 1 of 2"))).toBe(true);
  });

  it("stops fetching detail pages when the global deadline hits", async () => {
    const index = `<html><body>
      <a href="/events/show-one/">One</a>
      <a href="/events/show-two/">Two</a>
    </body></html>`;
    const fetched: string[] = [];
    const impl = (async (url: string | URL | Request) => {
      const key = String(url);
      fetched.push(key);
      if (key.endsWith("/events/")) {
        return new Response(index, { status: 200, headers: { "content-type": "text/html" } });
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
      return new Response(detailPage("Show", "2026-09-20T19:30:00-04:00"), {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    }) as typeof fetch;
    const result = await fetchSourceEvents({
      source: policy(),
      window,
      fetchImpl: impl,
      deadlineAt: new Date(Date.now() + 50),
    });
    // The in-flight detail fetch resolves after the deadline, so its body read
    // aborts and no events are kept; the second detail never starts.
    expect(result.events).toHaveLength(0);
    expect(result.warnings.some((w) => w.includes("truncated"))).toBe(true);
    expect(fetched).toHaveLength(2);
  }, 15_000);

  function manyPages(count: number) {
    const paths = Array.from({ length: count }, (_, index) => `/events/show-${index}/`);
    return {
      index: `<html>${paths.map((path) => `<a href="${path}">x</a>`).join("")}</html>`,
      html: (body: string) => new Response(body, { status: 200, headers: { "content-type": "text/html" } }),
    };
  }

  /** Runs the crawl's polite pauses on a fake clock. */
  async function withoutWaiting<T>(run: () => Promise<T>): Promise<T> {
    vi.useFakeTimers();
    try {
      const pending = run();
      await vi.runAllTimersAsync();
      return await pending;
    } finally {
      vi.useRealTimers();
    }
  }

  it("crawls detail pages two at a time", async () => {
    const { index, html } = manyPages(10);
    let active = 0;
    let peak = 0;
    const result = await withoutWaiting(() => fetchSourceEvents({
      source: policy(),
      window,
      fetchImpl: (async (url: string | URL | Request) => {
        if (String(url).endsWith("/events/")) return html(index);
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 20));
        active -= 1;
        return html(detailPage(`Show ${String(url).match(/\d+/)![0]}`, "2026-09-20T19:30:00-04:00"));
      }) as typeof fetch,
    }));
    expect(peak).toBe(2);
    expect(result.complete).toBe(true);
    expect(result.events.map((event) => event.title)).toEqual(Array.from({ length: 10 }, (_, i) => `Show ${i}`));
  });

  it("stops the crawl with time left to save the events it found", async () => {
    const { index, html } = manyPages(10);
    let details = 0;
    const result = await fetchSourceEvents({
      source: policy(),
      window,
      // Inside the reserve from the start, so only the first page is read.
      deadlineAt: new Date(Date.now() + 10_000),
      fetchImpl: (async (url: string | URL | Request) => {
        if (String(url).endsWith("/events/")) return html(index);
        details += 1;
        return html(detailPage("Show", "2026-09-20T19:30:00-04:00"));
      }) as typeof fetch,
    });
    expect(details).toBe(1);
    expect(result.events).toHaveLength(1);
    expect(result.warnings.join(" ")).toContain("truncated at 1/10 pages");
  });

  it("gives up after four unanswered pages instead of timing out on every page", async () => {
    const { index, html } = manyPages(20);
    const details = new Set<string>();
    const result = await withoutWaiting(() => fetchSourceEvents({
      source: policy(),
      window,
      fetchImpl: (async (url: string | URL | Request) => {
        if (String(url).endsWith("/events/")) return html(index);
        details.add(String(url));
        if (details.size > 1) throw new TypeError("fetch failed");
        return html(detailPage("Show", "2026-09-20T19:30:00-04:00"));
      }) as typeof fetch,
    }));
    expect(details.size).toBe(5);
    expect(result.events).toHaveLength(1);
    // Incomplete, so events on the unread pages are not marked missing.
    expect(result.complete).toBe(false);
    expect(result.warnings.join(" ")).toContain("the host stopped answering");
  });

  it("reads on past pages that no longer exist", async () => {
    const { index, html } = manyPages(8);
    const result = await withoutWaiting(() => fetchSourceEvents({
      source: policy(),
      window,
      fetchImpl: (async (url: string | URL | Request) => {
        if (String(url).endsWith("/events/")) return html(index);
        const page = Number(String(url).match(/\d+/)![0]);
        if (page >= 1 && page <= 5) return new Response("gone", { status: 404 });
        return html(detailPage(`Show ${page}`, "2026-09-20T19:30:00-04:00"));
      }) as typeof fetch,
    }));
    expect(result.events.map((event) => event.title)).toEqual(["Show 0", "Show 6", "Show 7"]);
  });

  it("keeps every night of a multi-date run that reuses one event URL", () => {
    const html = `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "Event",
          name: "SHU",
          startDate: "2026-10-15T20:00:00-04:00",
          url: "https://www.sopacnow.org/events/shu/",
        },
        {
          "@type": "Event",
          name: "SHU",
          startDate: "2026-10-16T20:00:00-04:00",
          url: "https://www.sopacnow.org/events/shu/",
        },
      ],
    })}</script>`;
    const parsed = parseJsonLdPayload(policy(), html, window);
    expect(parsed.events).toHaveLength(2);
    expect(parsed.events[0].sourceEventId).toBe("https://www.sopacnow.org/events/shu/");
    expect(parsed.events[1].sourceEventId).toContain("#2026-10-17T00:00:00.000Z");
  });
});

describe("eventbrite-organizer adapter", () => {
  const policy = () => source("crossroads-eventbrite");

  function organizerPage(events: unknown[]): string {
    return `<html><body><script>window.__state = ${JSON.stringify({ upcomingEvents: events })};</script></body></html>`;
  }

  const SHOW = {
    id: "1992011276351",
    eventbrite_event_id: "1992011276351",
    name: "Jeff Rosenstock",
    url: "https://www.eventbrite.com/e/jeff-rosenstock-tickets-1992011276351",
    start_date: "2026-09-19",
    start_time: "19:00:00",
    end_date: "2026-09-19",
    end_time: "23:00:00",
    timezone: "America/New_York",
    is_cancelled: false,
    summary: "Punk rock show",
    primary_venue: {
      name: "Crossroads",
      address: { address_1: "78 North Ave", city: "Garwood" },
    },
    image: { url: "https://img.evbuc.com/img/1.jpg" },
  };

  it("extracts upcoming events from the embedded organizer page state", async () => {
    const result = await fetchSourceEvents({
      source: policy(),
      window,
      fetchImpl: async () =>
        new Response(organizerPage([SHOW, { ...SHOW, eventbrite_event_id: "x2", id: "x2", name: "Cancelled Show", is_cancelled: true, start_date: "2026-10-01", end_date: "2026-10-01" }]), {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    });
    expect(result.errors).toEqual([]);
    expect(result.complete).toBe(true);
    expect(result.events).toHaveLength(2);
    expect(result.events[0]).toMatchObject({
      title: "Jeff Rosenstock",
      sourceEventId: "1992011276351",
      sourceUrl: "https://www.eventbrite.com/e/jeff-rosenstock-tickets-1992011276351",
      location: "Crossroads, 78 North Ave, Garwood",
      town: "Garwood",
      category: "Music",
      status: "scheduled",
      imageUrl: "https://img.evbuc.com/img/1.jpg",
    });
    expect(result.events[0].date.toISOString()).toBe("2026-09-19T23:00:00.000Z");
    expect(result.events[1].status).toBe("cancelled");
  });

  it("drops out-of-window events and fails closed on layout break", async () => {
    const stale = { ...SHOW, start_date: "2030-01-01", end_date: "2030-01-01" };
    const result = await fetchSourceEvents({
      source: policy(),
      window,
      fetchImpl: async () =>
        new Response(organizerPage([stale]), {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    });
    expect(result.events).toHaveLength(0);
    expect(result.complete).toBe(true); // layout valid, legitimately empty window

    const broken = await fetchSourceEvents({
      source: policy(),
      window,
      fetchImpl: async () =>
        new Response("<html><body>redesign</body></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    });
    expect(broken.complete).toBe(false);
    expect(broken.errors).toContain("Expected source layout marker was missing");
  });
});

describe("instagram-profile adapter", () => {
  const policy = () => source("stage-house-instagram");

  const POSTS = [
    "https://www.instagram.com/stagehousetavern/p/AAA111/",
    "https://www.instagram.com/stagehousetavern/p/BBB222/",
  ];
  const CAPTIONS: Record<string, { caption: string; posted: string }> = {
    [POSTS[0]]: {
      posted: "2026-09-10T14:00:00.000Z",
      caption: "LIVE MUSIC this Friday 9/18 — The Barn Dogs, 9pm. No cover!",
    },
    [POSTS[1]]: {
      posted: "2026-09-11T14:00:00.000Z",
      caption: "New brunch menu drops Sunday 🍳",
    },
  };

  function execImpl() {
    let current = "";
    return async (args: string[]): Promise<string> => {
      if (args[0] === "goto") {
        current = args[1];
        return "";
      }
      if (args[0] === "js" && args[1].includes("querySelectorAll")) {
        return JSON.stringify(POSTS);
      }
      if (args[0] === "js") {
        return JSON.stringify(CAPTIONS[current] ?? { caption: "", posted: "" });
      }
      throw new Error(`unexpected browse args: ${args.join(" ")}`);
    };
  }

  it("reads post captions through the browse session and extracts cited events", async () => {
    const sid = process.env.INSTAGRAM_COOKIE;
    delete process.env.INSTAGRAM_COOKIE; // force the browse transport
    generateJson.mockResolvedValueOnce({
      events: [
        {
          title: "The Barn Dogs live",
          description: "Live music, no cover",
          startIso: "2026-09-18T21:00:00-04:00",
          endIso: null,
          locationText: "Stage House Tavern, Scotch Plains",
          eventUrl: POSTS[0],
          cancelled: false,
        },
      ],
    });
    try {
      const result = await fetchSourceEvents({
        source: policy(),
        window,
        execImpl: execImpl(),
      });
      expect(result.errors).toEqual([]);
      expect(result.complete).toBe(true);
      expect(result.events).toHaveLength(1);
      expect(result.events[0]).toMatchObject({
        title: "The Barn Dogs live",
        town: "Scotch Plains",
        sourceUrl: POSTS[0],
      });
      // Stable key = post URL + event date + title slug, so two events from
      // one post do not collapse.
      expect(result.events[0].sourceEventId).toBe(
        `${POSTS[0]}#2026-09-19-the-barn-dogs-live`
      );
    } finally {
      if (sid === undefined) delete process.env.INSTAGRAM_COOKIE;
      else process.env.INSTAGRAM_COOKIE = sid;
    }
  });

  it("uses the web_profile_info endpoint when INSTAGRAM_COOKIE is set", async () => {
    const sid = process.env.INSTAGRAM_COOKIE;
    process.env.INSTAGRAM_COOKIE = "test-session";
    generateJson.mockResolvedValueOnce({
      events: [
        {
          title: "The Barn Dogs live",
          description: "",
          startIso: "2026-09-18T21:00:00-04:00",
          endIso: null,
          locationText: "Stage House Tavern, Scotch Plains",
          eventUrl: "https://www.instagram.com/p/AAA111/",
          cancelled: false,
        },
      ],
    });
    const profileJson = JSON.stringify({
      data: {
        user: {
          id: "1",
          edge_owner_to_timeline_media: {
            edges: [
              {
                node: {
                  shortcode: "AAA111",
                  taken_at_timestamp: 1789200000,
                  edge_media_to_caption: {
                    edges: [
                      { node: { text: "LIVE MUSIC Friday 9/18 — The Barn Dogs, 9pm" } },
                    ],
                  },
                },
              },
            ],
          },
        },
      },
    });
    try {
      const result = await fetchSourceEvents({
        source: policy(),
        window,
        fetchImpl: async (url) => {
          const u = String(url);
          if (u.includes("web_profile_info")) {
            return new Response(profileJson, {
              status: 200,
              headers: { "content-type": "application/json" },
            });
          }
          throw new Error(`unexpected fetch ${u}`);
        },
      });
      expect(result.errors).toEqual([]);
      expect(result.complete).toBe(true);
      expect(result.events).toHaveLength(1);
      expect(result.events[0].sourceUrl).toBe(
        "https://www.instagram.com/p/AAA111/"
      );
    } finally {
      if (sid === undefined) delete process.env.INSTAGRAM_COOKIE;
      else process.env.INSTAGRAM_COOKIE = sid;
    }
  });

  it("fails closed when the session cannot read the profile", async () => {
    const result = await fetchSourceEvents({
      source: policy(),
      window,
      execImpl: async () => {
        throw new Error("browse binary not found");
      },
    });
    expect(result.complete).toBe(false);
    expect(result.events).toEqual([]);
    expect(result.errors.join(" ")).toContain("Instagram session fetch failed");
  });

  it("fails closed when the profile renders no post links", async () => {
    const result = await fetchSourceEvents({
      source: policy(),
      window,
      execImpl: async (args) =>
        args[0] === "js" && args[1].includes("querySelectorAll")
          ? "[]"
          : "",
    });
    expect(result.complete).toBe(false);
    expect(result.errors.join(" ")).toContain("no post links");
  }, 15_000);
});

describe("libcal adapter", () => {
  function libCalEvent(id: number, featuredImage?: unknown) {
    return {
      id,
      title: `Library program ${id}`,
      startdt: "2026-09-12 10:00:00",
      enddt: "2026-09-12 11:00:00",
      location: { name: "Children's Room" },
      url: { public: `https://events.wmlnj.org/event/${id}` },
      ...(featuredImage === undefined ? {} : { featured_image: featuredImage }),
    };
  }

  it("uses each event's own featured image", () => {
    const parsed = parseLibCalPayload(source("wml-libcal"), {
      results: [libCalEvent(1, "https://d68g328n4ug0e.cloudfront.net/misc/5657/events/15909/2026_09_29_11_33_16.jpg")],
    }, window);
    expect(parsed.errors).toEqual([]);
    expect(parsed.events[0]).toMatchObject({
      title: "Library program 1",
      sourceUrl: "https://events.wmlnj.org/event/1",
      imageUrl: "https://d68g328n4ug0e.cloudfront.net/misc/5657/events/15909/2026_09_29_11_33_16.jpg",
    });
  });

  it("skips the calendar's shared template image, a missing image, and non-web values", () => {
    const parsed = parseLibCalPayload(source("wml-libcal"), {
      results: [
        libCalEvent(2, "https://lcimages.s3.amazonaws.com/data/feat_img/5657/template/1700154920.jpg"),
        libCalEvent(3),
        libCalEvent(4, ""),
        libCalEvent(5, "javascript:alert(1)"),
      ],
    }, window);
    expect(parsed.events).toHaveLength(4);
    expect(parsed.events.map((event) => event.imageUrl)).toEqual([undefined, undefined, undefined, undefined]);
  });

  /** Serves `pages` in order and records the query of each request. */
  function pagedFetch(pages: unknown[][]) {
    const queries: URLSearchParams[] = [];
    const impl = (async (url: string | URL | Request) => {
      const query = new URL(String(url)).searchParams;
      queries.push(query);
      return new Response(JSON.stringify({ results: pages[Number(query.get("page")) - 1] ?? [] }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    return { impl, queries };
  }
  const fullPage = (firstId: number, startdt: string) =>
    Array.from({ length: 50 }, (_, index) => ({ ...libCalEvent(firstId + index), startdt, enddt: startdt }));

  it("asks for all upcoming events and reads every page", async () => {
    const { impl, queries } = pagedFetch([fullPage(1, "2026-09-12 10:00:00"), [libCalEvent(51)]]);
    const result = await fetchSourceEvents({ source: source("wml-libcal"), window, fetchImpl: impl });
    expect(result.events).toHaveLength(51);
    expect(result.complete).toBe(true);
    expect(queries.map((query) => [query.get("date"), query.get("page")])).toEqual([
      ["0000-00-00", "1"], ["0000-00-00", "2"],
    ]);
  });

  it("stops paging once results pass the end of the window", async () => {
    const { impl, queries } = pagedFetch([
      [...fullPage(1, "2026-09-12 10:00:00").slice(1), ...fullPage(90, "2026-11-20 10:00:00").slice(0, 1)],
      fullPage(100, "2026-11-21 10:00:00"),
    ]);
    const result = await fetchSourceEvents({ source: source("wml-libcal"), window, fetchImpl: impl });
    expect(result.events).toHaveLength(49);
    expect(queries).toHaveLength(1);
  });

  it("collapses a run of slots that straddles a page break", async () => {
    const slot = (id: number, from: string, to: string) => ({
      ...libCalEvent(id), title: "Paw Buddies", startdt: `2026-09-13 ${from}:00`, enddt: `2026-09-13 ${to}:00`,
    });
    const { impl } = pagedFetch([
      [...fullPage(1, "2026-09-12 10:00:00").slice(1), slot(60, "18:00", "18:15")],
      [slot(61, "18:15", "18:30")],
    ]);
    const result = await fetchSourceEvents({ source: source("wml-libcal"), window, fetchImpl: impl });
    const paws = result.events.filter((event) => event.title === "Paw Buddies");
    expect(paws).toHaveLength(1);
    expect(paws[0]).toMatchObject({ sourceEventId: "60", endDate: new Date("2026-09-13T22:30:00.000Z") });
  });

  it("skips online programs, closings, room rentals, and residents-only programs", () => {
    const titles = (id: string, ...results: unknown[]) =>
      parseLibCalPayload(source(id), { results }, window).events.map((event) => event.title);
    const event = (title: string, extra: object = {}) => ({ ...libCalEvent(1), title, ...extra });
    expect(titles("summit-libcal",
      event("AI Talk", { online_event: true, location: "" }),
      event("Trivia Night (virtual)", { location: "" }),
      event("Strength Training", { location: "Online program" }),
      event("Presidents' Day", { categories_arr: [{ name: "Holiday Closing" }] }),
      event("Book Club of Realtors", { audiences: [{ name: "Non-Library" }] }),
      event("Pottery", { description: "<p>Open to Summit residents only.</p>" }),
      // LibCal flags hybrid talks as online even when they meet in a room.
      event("Do Animals Have Rights?", { online_event: true, location: "Liss Meeting Room" }),
      event("Chess Club"),
    )).toEqual(["Do Animals Have Rights?", "Chess Club"]);
    expect(titles("wml-libcal", event("Makerspace", { description: "Limited to Westfield residents." })))
      .toEqual(["Makerspace"]);
  });
});

describe("mylibrary-rss adapter", () => {
  it("parses Scotch Plains Public Library RSS items with date/time, images, and category hints", () => {
    const rss = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>Events | Scotch Plains Public Library</title>
    <item>
      <title>Saturday Storytime</title>
      <link>https://scotlib.events.mylibrary.digital/event?id=374895</link>
      <guid isPermaLink="true">https://scotlib.events.mylibrary.digital/event?id=374895</guid>
      <description>&lt;p&gt;&lt;strong&gt;Date/Time:&lt;/strong&gt; Sat, 12 Sep 2026, 10:00am - 10:30am&lt;/p&gt;&lt;p&gt;Stories and songs for families.&lt;/p&gt;</description>
      <media:content medium="image" url="https://events-calendar-public-us-east-2.s3.us-east-2.amazonaws.com/event-images/story.png" />
    </item>
    <item>
      <title>Drawing with Sandra</title>
      <link>https://scotlib.events.mylibrary.digital/event?id=462001</link>
      <guid isPermaLink="true">https://scotlib.events.mylibrary.digital/event?id=462001</guid>
      <description>&lt;p&gt;&lt;strong&gt;Date/Time:&lt;/strong&gt; Mon, 14 Sep 2026, 7:00pm - 8:30pm&lt;/p&gt;&lt;p&gt;Learn shading and contrast.&lt;/p&gt;</description>
    </item>
  </channel>
</rss>`;
    const parsed = parseMyLibraryRssPayload(source("scotch-plains-library-rss"), rss, window);
    expect(parsed.layoutValid).toBe(true);
    expect(parsed.errors).toEqual([]);
    expect(parsed.events).toHaveLength(2);
    expect(parsed.events[0]).toMatchObject({
      title: "Saturday Storytime",
      description: "Stories and songs for families.",
      town: "Scotch Plains",
      location: "Scotch Plains Public Library",
      category: "Family & Kids",
      sourceEventId: "mylibrary:374895",
      sourceUrl: "https://scotlib.events.mylibrary.digital/event?id=374895",
      imageUrl: "https://events-calendar-public-us-east-2.s3.us-east-2.amazonaws.com/event-images/story.png",
    });
    expect(parsed.events[0].date.toISOString()).toBe("2026-09-12T14:00:00.000Z");
    expect(parsed.events[0].endDate?.toISOString()).toBe("2026-09-12T14:30:00.000Z");
    expect(parsed.events[1]).toMatchObject({
      title: "Drawing with Sandra",
      category: "Arts & Culture",
      sourceEventId: "mylibrary:462001",
      imageUrl: undefined,
    });
  });

  function rssFeed(...items: Array<{ id: number; title: string; when: string; about?: string }>): string {
    return `<rss version="2.0"><channel>${items.map(({ id, title, when, about = "" }) => `<item>
      <title>${title}</title><link>https://scotlib.events.mylibrary.digital/event?id=${id}</link>
      <description>&lt;p&gt;&lt;strong&gt;Date/Time:&lt;/strong&gt; ${when}&lt;/p&gt;&lt;p&gt;${about}&lt;/p&gt;</description>
    </item>`).join("")}</channel></rss>`;
  }

  it("turns four back-to-back Paw Buddies slots into one event", () => {
    // The wording gives residents a head start; neighbors can still attend.
    const about = "Registration opens Jan. 4 to children who are residents of Scotch Plains only. "
      + "Cardholders from other neighboring communities can sign up as a guest starting Friday.";
    const parsed = parseMyLibraryRssPayload(source("scotch-plains-library-rss"), rssFeed(
      { id: 1, title: "Paw Buddies (Grades K-5)", when: "Mon, 14 Sep 2026, 6:00pm - 6:15pm", about },
      { id: 2, title: "Paw Buddies (Grades K-5)", when: "Mon, 14 Sep 2026, 6:15pm - 6:30pm", about },
      { id: 3, title: "Paw Buddies (Grades K-5)", when: "Mon, 14 Sep 2026, 6:30pm - 6:45pm", about },
      { id: 4, title: "Paw Buddies (Grades K-5)", when: "Mon, 14 Sep 2026, 6:45pm - 7:00pm", about },
    ), window);
    expect(parsed.events).toHaveLength(1);
    expect(parsed.events[0]).toMatchObject({
      sourceEventId: "mylibrary:1",
      date: new Date("2026-09-14T22:00:00.000Z"),
      endDate: new Date("2026-09-14T23:00:00.000Z"),
    });
  });

  it("skips virtual and residents-only programs", () => {
    const parsed = parseMyLibraryRssPayload(source("scotch-plains-library-rss"), rssFeed(
      { id: 1, title: "Webinar: Tax Planning", when: "Mon, 14 Sep 2026, 6:00pm - 7:00pm" },
      { id: 2, title: "Art Lab", when: "Mon, 14 Sep 2026, 6:00pm - 7:00pm", about: "Scotch Plains cardholders only." },
      { id: 3, title: "Film Night", when: "Mon, 14 Sep 2026, 6:00pm - 7:00pm" },
    ), window);
    expect(parsed.errors).toEqual([]);
    expect(parsed.events.map((event) => event.title)).toEqual(["Film Night"]);
  });

  it("fails layout validation on non-RSS payloads", () => {
    const parsed = parseMyLibraryRssPayload(source("scotch-plains-library-rss"), "<html>blocked</html>", window);
    expect(parsed.layoutValid).toBe(false);
    expect(parsed.events).toEqual([]);
  });
});

describe("LibraryCalendar iCal", () => {
  it("names the library for its own address and leaves out programs in a virtual room", () => {
    const event = (uid: string, extra: string[]) => [
      "BEGIN:VEVENT", `UID:${uid}`, `SUMMARY:${uid}`, "DTSTART:20270115T000000Z", "DTEND:20270115T010000Z", ...extra, "END:VEVENT",
    ];
    const payload = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN",
      ...event("concert", ["LOCATION:377 Elkwood Ave\\, New Providence\\, NJ\\, 07974\\, US", "ROOM:Conti Room (Large)"]),
      ...event("brewery", ["LOCATION:140 Spring Street Unit C\\, New Providence\\, NJ\\, US"]),
      ...event("webinar", ["LOCATION:US", "ROOM:Virtual"]),
      ...event("cooking class", ["LOCATION:US", "ROOM:Online"]),
      ...event("zoom talk", ["LOCATION:US", "ROOM:Online via Zoom"]),
      "END:VCALENDAR"].join("\r\n");
    const { events } = parseICalPayload(
      sourceById("new-providence-library-ical")!, payload,
      makeIngestionWindow({ fromLocalDate: "2027-01-01", toLocalDate: "2027-02-01" })
    );
    expect(events.map((item) => [item.title, item.location])).toEqual([
      ["concert", "New Providence Memorial Library, 377 Elkwood Ave, New Providence"],
      ["brewery", "140 Spring Street Unit C, New Providence, NJ, US"],
    ]);
  });
});
