import { describe, expect, it, vi } from "vitest";
import type { GenerateJson } from "../../ai";
import { extractEventsWithLlm, validateExtraction } from "../llm-extractor";
import { makeIngestionWindow } from "../runner";
import { sourceById } from "../source-registry";
import type { EventSourcePolicy } from "../types";

const source = {
  id: "patch-westfield-llm", name: "Westfield Patch Calendar", type: "llm-extract",
  url: "https://patch.com/new-jersey/westfield/calendar",
  publicUrl: "https://patch.com/new-jersey/westfield/calendar",
  town: "Westfield", timezone: "America/New_York", autoApprove: false,
  group: "nearby-venues", allowedHosts: ["patch.com"],
  expectedContentTypes: ["text/html"], minimumExpectedEvents: 0,
  missingGraceRuns: 2, timeoutMs: 12_000, maxResponseBytes: 4_000_000,
  anomalyFloorRatio: 0.25, freshnessThresholdHours: 36,
} as unknown as EventSourcePolicy;

const window = {
  from: new Date("2026-08-01T00:00:00Z"),
  to: new Date("2026-12-01T00:00:00Z"),
  fromLocalDate: "2026-08-01",
  toLocalDate: "2026-12-01",
};

describe("validateExtraction", () => {
  it("maps a valid item onto the canonical observation", () => {
    const { events, errors } = validateExtraction(source, {
      events: [{
        title: "Cider Tasting on the Green",
        description: "Local orchards pour.",
        startIso: "2026-09-19T14:00:00",
        endIso: "2026-09-19T17:00:00",
        locationText: "Town Green, Westfield NJ",
        eventUrl: "https://patch.com/e/cider",
        cancelled: false,
      }],
    }, window);

    expect(errors).toHaveLength(0);
    expect(events).toHaveLength(1);
    expect(events[0].sourceEventId).toBe("https://patch.com/e/cider");
    expect(events[0].town).toBe("Westfield");
    expect(events[0].status).toBe("scheduled");
  });

  it("drops items with no date, bad dates, or no location, and says why", () => {
    const { events, errors } = validateExtraction(source, {
      events: [
        { title: "No Date", startIso: "sometime soon", locationText: "Downtown" },
        { title: "No Location", startIso: "2026-09-19T14:00:00", locationText: "" },
        { title: "", startIso: "2026-09-19T14:00:00", locationText: "Downtown" },
        "not an object",
      ],
    }, window);

    expect(events).toHaveLength(0);
    expect(errors).toHaveLength(4);
    expect(errors.join(" ")).toContain("No Date");
    expect(errors.join(" ")).toContain("No Location");
  });

  it("falls back to the source page when the model offers no absolute URL", () => {
    const { events } = validateExtraction(source, {
      events: [{
        title: "Unlinked Event",
        startIso: "2026-09-20T10:00:00",
        locationText: "Mindowaskin Park",
        eventUrl: "javascript:alert(1)",
      }],
    }, window);

    expect(events[0].sourceUrl).toBe(source.publicUrl);
    expect(events[0].sourceEventId).toContain("fallback:");
  });

  it("excludes events outside the ingestion window silently", () => {
    const { events, errors } = validateExtraction(source, {
      events: [{ title: "Next Year", startIso: "2027-06-01T10:00:00", locationText: "Somewhere" }],
    }, window);
    expect(events).toHaveLength(0);
    expect(errors).toHaveLength(0);
  });

  it("files an event under the town its location names", () => {
    const townFor = (locationText: string) => validateExtraction(source, {
      events: [{ title: "Concert", startIso: "2026-09-21T19:00:00", locationText }],
    }, window).events[0].town;
    expect(townFor("UCPAC, 1601 Irving Street, Rahway, NJ")).toBe("Rahway");
    expect(townFor("Shady Rest, 820 Jerusalem Rd, Scotch Plains")).toBe("Scotch Plains");
    expect(townFor("SOPAC, South Orange NJ")).toBe("South Orange");
    expect(townFor("The Main Stage")).toBe("Westfield");
  });

  it("does not accept this site as a listed event's page", () => {
    const { events } = validateExtraction(source, {
      events: [{ title: "Crafts", startIso: "2026-09-21T10:00:00", locationText: "Library", eventUrl: "https://www.westfieldbuzz.com/events/1" }],
    }, window);
    expect(events[0].sourceUrl).toBe(source.publicUrl);
    expect(events[0].sourceEventId).toContain("fallback:");
  });

  it("marks a stated cancellation", () => {
    const { events } = validateExtraction(source, {
      events: [{ title: "Rained Out", startIso: "2026-09-21T10:00:00", locationText: "Town Green", cancelled: true }],
    }, window);
    expect(events[0].status).toBe("cancelled");
  });
});

const answer = (payload: unknown) => vi.fn<GenerateJson>(async () => payload);

describe("extractEventsWithLlm", () => {
  it("skips cleanly with a clear error when the AI Gateway is unreachable", async () => {
    const generate = vi.fn<GenerateJson>(async () => { throw new Error("AI Gateway authentication failed"); });
    const result = await extractEventsWithLlm({ source, pageText: "whatever", window, generate });
    expect(result.events).toHaveLength(0);
    expect(result.errors.join(" ")).toContain("AI Gateway authentication failed");
  });

  it("parses a successful model response end to end", async () => {
    const generate = answer({
      events: [{ title: "Fall Festival", startIso: "2026-10-03T11:00:00", locationText: "Downtown Westfield" }],
    });
    const result = await extractEventsWithLlm({ source, pageText: "page", window, generate });
    expect(result.errors).toHaveLength(0);
    expect(result.events.map((event) => event.title)).toEqual(["Fall Festival"]);
    expect(generate.mock.calls[0]![0]).toMatchObject({ webSearch: false });
    expect(generate.mock.calls[0]![0].prompt).toContain("page");
  });

  it("surfaces a failed call as an error rather than throwing", async () => {
    const generate = vi.fn<GenerateJson>(async () => { throw new Error("Insufficient funds (HTTP 402)"); });
    const result = await extractEventsWithLlm({ source, pageText: "page", window, generate });
    expect(result.events).toHaveLength(0);
    expect(result.errors.join(" ")).toContain("402");
  });

  it("treats malformed model output as failure, not as zero events", async () => {
    const result = await extractEventsWithLlm({ source, pageText: "page", window, generate: answer("not an object") });
    expect(result.errors.length).toBeGreaterThan(0);
  });
});

describe("llm-search mode", () => {
  const searchSource = {
    ...source,
    id: "westfield-llm-search",
    type: "llm-search",
    url: "https://westfieldbuzz.com/sources/web-search",
    publicUrl: "https://westfieldbuzz.com",
  } as unknown as EventSourcePolicy;

  it("keeps cited results and drops uncited ones", async () => {
    // The street-fair case: search surfaces a real event with a citation, and a
    // hallucinated one without. Only the cited event survives.
    const generate = answer({
      events: [
        { title: "Westfield Street Fair & Craft Show", startIso: "2026-08-22T11:00:00",
          locationText: "South Avenue West & Boulevard, Westfield",
          eventUrl: "https://allevents.in/westfield-nj/street-fair" },
        { title: "Made Up Gala", startIso: "2026-08-22T19:00:00", locationText: "Somewhere, Westfield" },
      ],
    });
    const result = await extractEventsWithLlm({ source: { ...searchSource, searchQueries: ["one angle"] } as EventSourcePolicy, pageText: "", window, generate });

    expect(result.events.map((event) => event.title)).toEqual(["Westfield Street Fair & Craft Show"]);
    expect(result.events[0].sourceUrl).toBe("https://allevents.in/westfield-nj/street-fair");
    expect(result.errors.join(" ")).toContain("uncited");
  });

  const found = (title: string, eventUrl: string, extra: object = {}) =>
    ({ title, eventUrl, startIso: "2026-10-03T19:00:00", locationText: "Town Green, Westfield", ...extra });
  const search = async (...events: unknown[]) => extractEventsWithLlm({
    source: { ...searchSource, searchQueries: ["one angle"] }, pageText: "", window, generate: answer({ events }),
  });
  const titles = async (...events: unknown[]) => (await search(...events)).events.map((event) => event.title);

  it("drops a result that cites this site, without failing the run", async () => {
    const result = await search(
      found("Drop-in New Year Crafts", "https://westfieldbuzz.com/events/abc"),
      found("Drop-in Crafts", "https://WWW.westfieldbuzz.com/weekend"),
      found("Jazz Night", "https://example.com/jazz"),
    );
    expect(result.events.map((event) => event.title)).toEqual(["Jazz Night"]);
    expect(result.errors).toEqual([]);
    expect(result.warnings.join(" ")).toContain("cited westfieldbuzz.com");
  });

  it("merges one event reported with different titles or links", async () => {
    expect(await titles(
      found("Harvest Fair", "https://a.example/harvest"),
      found("HARVEST FAIR!", "https://b.example/fair"),
      found("Westfield Harvest Fair 2026", "http://www.a.example/harvest/?utm_source=x"),
    )).toEqual(["Harvest Fair"]);
  });

  it("keeps different events that cite one listing page, and one title on two days", async () => {
    expect(await titles(
      found("Harvest Fair", "https://a.example/events"),
      found("Jazz Night", "https://a.example/events"),
      found("Harvest Fair", "https://a.example/events", { startIso: "2026-10-04T19:00:00" }),
    )).toEqual(["Harvest Fair", "Jazz Night", "Harvest Fair"]);
  });

  it("uses the Eastern day, so an evening event is not split from its morning twin", async () => {
    expect(await titles(
      found("Harvest Fair", "https://a.example/1", { startIso: "2026-10-03T10:00:00" }),
      found("Harvest Fair", "https://a.example/2", { startIso: "2026-10-03T21:00:00" }),
    )).toEqual(["Harvest Fair"]);
  });

  it("files races, markets, and historic houses under their categories", async () => {
    const result = await search(
      found("Turkey Trot 5K", "https://a.example/5k"),
      found("Winter Farmers' Market", "https://a.example/market"),
      found("Hearth Cooking", "https://a.example/hearth", { locationText: "Miller-Cory House Museum, 614 Mountain Ave, Westfield" }),
      found("Jazz Night", "https://a.example/jazz"),
    );
    expect(result.events.map((event) => event.category)).toEqual([
      "Sports & Recreation", "Markets", "History", "Community",
    ]);
  });

  it("searches for races, historic houses, and markets, in a bounded number of angles", async () => {
    const generate = answer({ events: [] });
    await extractEventsWithLlm({ source: searchSource, pageText: "", window, generate });
    const prompts = generate.mock.calls.map(([call]) => call.prompt).join("\n");
    for (const topic of ["5K races", "Trailside", "Miller-Cory", "Durand-Hedden", "night markets"]) {
      expect(prompts).toContain(topic);
    }
    expect(generate.mock.calls.length).toBeLessThanOrEqual(10);
  });

  it("asks the model to search the web, once per angle", async () => {
    const generate = answer({ events: [] });
    await extractEventsWithLlm({ source: searchSource, pageText: "", window, generate });

    expect(generate.mock.calls.length).toBeGreaterThan(1);
    for (const [call] of generate.mock.calls) {
      expect(call.webSearch).toBe(true);
      expect(call.prompt).toContain("Westfield");
    }
  });
});

describe("runs and deadlines", () => {
  const source = sourceById("cdc-theatre-llm")!;
  const during = makeIngestionWindow({ fromLocalDate: "2027-02-20", toLocalDate: "2027-04-01" });
  const item = (startIso: string, endIso: string | null) => ({
    title: "Grey Gardens", description: "", startIso, endIso, locationText: "", eventUrl: null, cancelled: false,
  });

  it("keeps a show that opened earlier until its run ends", () => {
    const { events } = validateExtraction(source, { events: [
      item("2027-02-12T00:00:00", "2027-02-28T00:00:00"),
      item("2027-02-12T00:00:00", null),
    ] }, during);
    expect(events).toHaveLength(1);
    expect(events[0].location).toBe("CDC Theatre, 78 Winans Ave, Cranford");
  });

  it("gives the model only the time the crawl has left", async () => {
    const generate = vi.fn(async () => ({ events: [] }));
    const run = (ms: number) => extractEventsWithLlm({
      source, pageText: "x", window: during, generate, deadlineAt: new Date(Date.now() + ms),
    });
    await run(50_000);
    expect((generate.mock.calls[0] as unknown as [{ timeoutMs: number }])[0].timeoutMs).toBeLessThanOrEqual(30_000);
    const late = await run(10_000);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(late.errors.join()).toContain("deadline");
  });
});
