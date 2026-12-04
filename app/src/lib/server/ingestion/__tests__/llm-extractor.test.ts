import { describe, expect, it, vi } from "vitest";
import type { GenerateJson } from "../../ai";
import { extractEventsWithLlm, validateExtraction } from "../llm-extractor";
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
