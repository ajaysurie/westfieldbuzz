import { describe, expect, it, vi } from "vitest";
import { emptySearchIntent } from "../event-intent";
import { handleEventSearch } from "@/app/api/event-search/handler";
import type { EventRepository } from "../event-retrieval";
import { eventFixture } from "./test-events";
import type { GenerateJson } from "@/lib/server/ai";
import { MAX_CANDIDATES_IN_PROMPT } from "@/lib/server/search-matcher";

const NOW = new Date("2026-08-19T16:00:00.000Z");
/** No AI Gateway: every model call fails the way an unconfigured deploy does. */
const noModel: GenerateJson = async () => { throw new Error("AI Gateway authentication failed"); };

function request(body: unknown): Request {
  return new Request("http://localhost/api/event-search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/event-search", () => {
  it("returns deterministic fallback results when no model key is present", async () => {
    const repository: EventRepository = {
      async listPublishedEvents() {
        return [
          eventFixture({ id: "music", title: "Friday Night Jazz", date: "2026-08-21T23:00:00.000Z", category: "Music", town: "Cranford", isFree: true, costAmount: 0 }),
          eventFixture({ id: "sport", title: "Friday Soccer", date: "2026-08-21T23:00:00.000Z", category: "Sports & Recreation", town: "Cranford" }),
        ];
      },
    };
    const response = await handleEventSearch(request({ query: "free music Friday night near Cranford" }), { repository, now: NOW, skipRateLimit: true, generate: noModel });
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.fallbackUsed).toBe(true);
    expect(payload.results[0].event.id).toBe("music");
    expect(payload.results[0].reason).toMatch(/free|music|Cranford/i);
  });

  it("returns an honest no-match state with relaxation suggestions", async () => {
    const repository: EventRepository = { async listPublishedEvents() { return []; } };
    const response = await handleEventSearch(request({ query: "indoors Saturday for a 5-year-old" }), { repository, now: NOW, skipRateLimit: true, generate: noModel });
    const payload = await response.json();
    expect(payload.ok).toBe(true);
    expect(payload.results).toEqual([]);
    expect(payload.suggestions).toContain("Indoors or outdoors");
    expect(JSON.stringify(payload)).not.toMatch(/sample|made up|suggested event/i);
    expect(payload.unresolvedConstraints).toEqual([]);
    expect(payload.suggestions).toContain("Any day");
  });

  it("validates query and prior intent limits", async () => {
    const repository: EventRepository = { async listPublishedEvents() { return []; } };
    const tooLong = await handleEventSearch(request({ query: "x".repeat(401) }), { repository, now: NOW, skipRateLimit: true, generate: noModel });
    const badIntent = await handleEventSearch(request({ query: "music", intent: { version: 99 } }), { repository, now: NOW, skipRateLimit: true, generate: noModel });
    expect(tooLong.status).toBe(400);
    expect(badIntent.status).toBe(400);
  });

  it("rejects an oversized streaming body before JSON parsing", async () => {
    const response = await handleEventSearch(
      new Request("http://localhost/api/event-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "x", padding: "y".repeat(20_000) }),
      }),
      { skipRateLimit: true, generate: noModel }
    );
    expect(response.status).toBe(413);
  });

  it("honors the shared rate limiter", async () => {
    const response = await handleEventSearch(request({ query: "music" }), {
      ingressLimiter: async () => false,
    });
    expect(response.status).toBe(429);
  });

  it("does not charge expensive quota for malformed requests, but charges a valid one once", async () => {
    let quotaCalls = 0;
    const quotaLimiter = async () => {
      quotaCalls += 1;
      return true;
    };
    const common = {
      ingressLimiter: async () => true,
      quotaLimiter,
      repository: { async listPublishedEvents() { return []; } } satisfies EventRepository,
      now: NOW,
    };

    const invalidJson = await handleEventSearch(
      new Request("http://localhost/api/event-search", { method: "POST", body: "{" }),
      common
    );
    const invalidIntent = await handleEventSearch(request({ query: "music", intent: { version: 99 } }), common);
    const valid = await handleEventSearch(request({ query: "music" }), common);

    expect(invalidJson.status).toBe(400);
    expect(invalidIntent.status).toBe(400);
    expect(valid.status).toBe(200);
    expect(quotaCalls).toBe(1);
  });

  it("runs a structured intent without parsing, charging quota because the matcher runs", async () => {
    let ingressCalls = 0;
    let quotaCalls = 0;
    const parser = { parse: vi.fn() };
    const intent = { ...emptySearchIntent(), categories: ["Music" as const], towns: ["Cranford"] };
    const listPublishedEvents = vi.fn(async () => [
      eventFixture({ id: "jazz", title: "Jazz Night", date: "2026-08-22T23:00:00.000Z", category: "Music", town: "Cranford" }),
    ]);
    const repository: EventRepository = { listPublishedEvents };
    const generate = vi.fn<GenerateJson>(async () => ({ matches: [], reasons: [], narrative: [] }));

    const response = await handleEventSearch(request({ mode: "structured", intent }), {
      repository,
      parser,
      generate,
      now: NOW,
      ingressLimiter: async () => { ingressCalls += 1; return true; },
      quotaLimiter: async () => { quotaCalls += 1; return true; },
    });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.intent).toEqual(intent);
    expect(listPublishedEvents).toHaveBeenCalledTimes(1);
    expect(ingressCalls).toBe(1);
    expect(quotaCalls).toBe(1);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(parser.parse).not.toHaveBeenCalled();
  });

  it("returns a privacy-safe controlled inventory configuration error", async () => {
    const repository: EventRepository = { async listPublishedEvents() { throw new Error("FIREBASE_PRIVATE_KEY=super-secret"); } };
    const response = await handleEventSearch(request({ query: "music" }), { repository, now: NOW, skipRateLimit: true, generate: noModel });
    const body = await response.text();
    expect(response.status).toBe(503);
    expect(body).toContain("inventory_unavailable");
    expect(body).not.toContain("super-secret");
    expect(body).not.toContain("FIREBASE_PRIVATE_KEY");
  });

  it("loads events while parsing and reuses them when the intent fits the default window", async () => {
    const listPublishedEvents = vi.fn(async () => [
      eventFixture({ id: "jazz", title: "Friday Night Jazz", date: "2026-08-21T23:00:00.000Z", category: "Music" }),
      eventFixture({ id: "later", title: "Autumn Fair", date: "2026-09-12T15:00:00.000Z", category: "Community" }),
    ]);
    let listedBeforeParse = false;
    const parser = {
      async parse() {
        listedBeforeParse = listPublishedEvents.mock.calls.length === 1;
        return { ...emptySearchIntent(), dateWindow: { startDate: "2026-08-21", endDate: "2026-08-21" } };
      },
    };
    const response = await handleEventSearch(request({ query: "jazz Friday" }), {
      repository: { listPublishedEvents },
      parser,
      now: NOW,
      skipRateLimit: true,
      generate: noModel,
    });
    const payload = await response.json();
    expect(payload.ok).toBe(true);
    expect(listedBeforeParse).toBe(true);
    expect(listPublishedEvents).toHaveBeenCalledTimes(1);
    // Counts events inside the parsed window, not the whole prefetched window.
    expect(payload.meta.candidateCount).toBe(1);
    expect(payload.meta.timings).toEqual({
      parseMs: expect.any(Number),
      retrieveMs: expect.any(Number),
      matchMs: expect.any(Number),
    });
  });

  it("fetches again when the intent's dates fall outside the prefetched window", async () => {
    const listPublishedEvents = vi.fn(async () => []);
    const parser = {
      async parse() {
        return { ...emptySearchIntent(), dateWindow: { startDate: "2027-03-01", endDate: "2027-03-02" } };
      },
    };
    await handleEventSearch(request({ query: "March" }), {
      repository: { listPublishedEvents },
      parser,
      now: NOW,
      skipRateLimit: true,
      generate: noModel,
    });
    expect(listPublishedEvents).toHaveBeenCalledTimes(2);
    const second = (listPublishedEvents.mock.calls[1] as unknown as [{ from: Date }])[0];
    expect(second.from.toISOString().slice(0, 7)).toBe("2027-03");
  });

  it("reports the events the model was shown, not every eligible event", async () => {
    const events = Array.from({ length: MAX_CANDIDATES_IN_PROMPT + 15 }, (_, index) =>
      eventFixture({ id: `e${index}`, title: `Program ${index}`, date: new Date(Date.UTC(2026, 7, 20 + (index % 20), 16)).toISOString() })
    );
    const generate = vi.fn<GenerateJson>(async () => ({ matches: ["1"], reasons: [{ eventId: "1", reason: "fits" }], narrative: [] }));
    const response = await handleEventSearch(request({ query: "programs" }), {
      repository: { async listPublishedEvents() { return events; } },
      parser: { async parse() { return emptySearchIntent(); } },
      generate,
      now: NOW,
      skipRateLimit: true,
    });
    const payload = await response.json();
    expect(generate).toHaveBeenCalledTimes(1);
    expect(payload.meta.candidateCount).toBe(MAX_CANDIDATES_IN_PROMPT);
  });

  it("matches a removed chip's remaining filters with the model", async () => {
    const generate = vi.fn<GenerateJson>(async () => ({ matches: ["2"], reasons: [{ eventId: "2", reason: "storytime" }], narrative: [] }));
    const intent = { ...emptySearchIntent(), keywords: ["storytime"] };
    const response = await handleEventSearch(request({ mode: "structured", intent }), {
      repository: { async listPublishedEvents() {
        return [
          eventFixture({ id: "chess", title: "Chess Lessons", date: "2026-08-21T15:00:00.000Z" }),
          eventFixture({ id: "story", title: "Family Storytime", date: "2026-08-22T15:00:00.000Z" }),
        ];
      } },
      generate,
      now: NOW,
      skipRateLimit: true,
    });
    const payload = await response.json();
    expect(payload.results.map((item: { event: { id: string } }) => item.event.id)).toEqual(["story"]);
    expect(generate.mock.calls[0]![0].prompt).toContain("Subject: storytime");
  });

  it("lists everything in range, without the model, once no subject is left", async () => {
    const generate = vi.fn<GenerateJson>(async () => ({ matches: [], reasons: [], narrative: [] }));
    const response = await handleEventSearch(request({ mode: "structured", intent: { ...emptySearchIntent(), towns: ["Rahway"] } }), {
      repository: { async listPublishedEvents() {
        return [
          eventFixture({ id: "dance", title: "Nutcracker", date: "2026-08-21T15:00:00.000Z", town: "Rahway" }),
          eventFixture({ id: "elsewhere", title: "Book Sale", date: "2026-08-22T15:00:00.000Z", town: "Summit" }),
        ];
      } },
      generate,
      now: NOW,
      skipRateLimit: true,
    });
    const payload = await response.json();
    expect(payload.results.map((item: { event: { id: string } }) => item.event.id)).toEqual(["dance"]);
    expect(payload.fallbackUsed).toBe(false);
    expect(generate).not.toHaveBeenCalled();
  });

  it("says so, and drops unrelated events, when the matcher is unavailable", async () => {
    const response = await handleEventSearch(request({ query: "jazz" }), {
      repository: { async listPublishedEvents() {
        return [
          eventFixture({ id: "chess", title: "Chess Lessons", date: "2026-08-21T15:00:00.000Z" }),
          eventFixture({ id: "jazz", title: "Jazz Night", date: "2026-08-22T23:00:00.000Z", category: "Music" }),
        ];
      } },
      parser: { async parse() { return { ...emptySearchIntent(), categories: ["Music" as const] }; } },
      generate: noModel,
      now: NOW,
      skipRateLimit: true,
    });
    const payload = await response.json();
    expect(payload.fallbackUsed).toBe(true);
    expect(payload.results.map((item: { event: { id: string } }) => item.event.id)).toEqual(["jazz"]);
  });

  it("still lists tonight's events when no model is available", async () => {
    const response = await handleEventSearch(request({ query: "what's going on tonight" }), {
      repository: { async listPublishedEvents() {
        return [eventFixture({ id: "show", title: "Late Show", date: "2026-08-20T01:00:00.000Z" })];
      } },
      generate: noModel,
      now: NOW,
      skipRateLimit: true,
    });
    const payload = await response.json();
    expect(payload.results.map((item: { event: { id: string } }) => item.event.id)).toEqual(["show"]);
  });

  it("keeps the no-model answer on the category asked for", async () => {
    const response = await handleEventSearch(request({ query: "Free live music Friday night" }), {
      repository: { async listPublishedEvents() {
        return [
          eventFixture({ id: "chess", title: "Chess Night", date: "2026-08-21T23:00:00.000Z" }),
          eventFixture({ id: "concert", title: "Library Concert", date: "2026-08-21T23:30:00.000Z" }),
        ];
      } },
      generate: noModel,
      now: NOW,
      skipRateLimit: true,
    });
    const payload = await response.json();
    expect(payload.results.map((item: { event: { id: string } }) => item.event.id)).toEqual(["concert"]);
  });

  it.each(["Show me trivia", "trivia and a movie"])("finds a title match without the model for %s", async (query) => {
    const response = await handleEventSearch(request({ query }), {
      repository: { async listPublishedEvents() {
        return [
          eventFixture({ id: "trivia", title: "Trivia Night", date: "2026-08-21T23:00:00.000Z" }),
          eventFixture({ id: "chess", title: "Chess Lessons", date: "2026-08-21T23:00:00.000Z" }),
        ];
      } },
      generate: noModel,
      now: NOW,
      skipRateLimit: true,
    });
    const payload = await response.json();
    expect(payload.results.map((item: { event: { id: string } }) => item.event.id)).toEqual(["trivia"]);
  });

  it("lets a follow-up clear a saved preference", async () => {
    const preferences = { towns: ["Westfield"], driveMinutes: null, childAges: [], interests: [], indoorPreference: "either", budgetMax: null, personalizeFriday: false };
    const search = (body: Record<string, unknown>) => handleEventSearch(request({ ...body, preferences }), {
      repository: { async listPublishedEvents() {
        return [eventFixture({ id: "cranford", title: "Cranford Concert", date: "2026-08-22T23:00:00.000Z", town: "Cranford" })];
      } },
      parser: { async parse() { return emptySearchIntent(); } },
      generate: async () => ({ matches: ["1"], reasons: [{ eventId: "1", reason: "concert" }], narrative: [] }),
      now: NOW,
      skipRateLimit: true,
    }).then((response) => response.json());

    const first = await search({ query: "concerts" });
    expect(first.intent.towns).toEqual(["Westfield"]);
    expect(first.results).toEqual([]);
    const cleared = await search({ query: "Any town", intent: first.intent });
    expect(cleared.intent.towns).toEqual([]);
    expect(cleared.results).toHaveLength(1);
  });

  it("rules out events whose stated facts break the request", async () => {
    const generate = vi.fn<GenerateJson>(async () => ({ matches: [], reasons: [], narrative: [] }));
    const date = "2026-08-22T23:00:00.000Z";
    await handleEventSearch(request({ query: "free drop-in for a 5 year old" }), {
      repository: { async listPublishedEvents() {
        return [
          eventFixture({ id: "adults", title: "Adults Night", date, minAge: 18 }),
          eventFixture({ id: "paid", title: "Paid Show", date, costAmount: 30, isFree: false }),
          eventFixture({ id: "signup", title: "Signup Class", date, availability: "registration-required" }),
          eventFixture({ id: "unstated", title: "Puppet Show", date }),
        ];
      } },
      parser: { async parse() { return { ...emptySearchIntent(), partyAges: [5], registration: "drop-in" as const, budget: { freeOnly: true, maxAmount: null } }; } },
      generate,
      now: NOW,
      skipRateLimit: true,
    });
    const { prompt } = generate.mock.calls[0]![0];
    expect(prompt).toContain("Puppet Show");
    expect(prompt).not.toContain("Adults Night");
    expect(prompt).not.toContain("Paid Show");
    expect(prompt).not.toContain("Signup Class");
  });

  it("leaves out events that are already over and keeps date-only events for tonight", async () => {
    const response = await handleEventSearch(request({ query: "tonight" }), {
      repository: { async listPublishedEvents() {
        return [
          eventFixture({ id: "over", title: "Early Concert", date: "2026-08-19T21:00:00.000Z", endDate: "2026-08-19T22:00:00.000Z" }),
          eventFixture({ id: "date-only", title: "Town Festival", date: "2026-08-19T04:00:00.000Z" }),
          eventFixture({ id: "later", title: "Late Show", date: "2026-08-20T01:00:00.000Z" }),
        ];
      } },
      parser: { async parse() {
        return { ...emptySearchIntent(), dateWindow: { startDate: "2026-08-19", endDate: "2026-08-19" }, timeOfDay: ["evening" as const] };
      } },
      generate: noModel,
      now: new Date("2026-08-19T23:30:00.000Z"),
      skipRateLimit: true,
    });
    const payload = await response.json();
    expect(payload.results.map((item: { event: { id: string } }) => item.event.id).sort()).toEqual(["date-only", "later"]);
  });

  it("finds a late event behind two thousand earlier ones", async () => {
    const events = Array.from({ length: 2000 }, (_, index) =>
      eventFixture({ id: `e${index}`, title: `Program ${index}`, date: "2026-09-01T16:00:00.000Z" }));
    events.push(eventFixture({ id: "late", title: "Jazz Night", date: "2026-11-10T23:00:00.000Z" }));
    const response = await handleEventSearch(request({ query: "jazz" }), {
      repository: { async listPublishedEvents(window) { return events.slice(0, window.limit); } },
      generate: noModel,
      now: NOW,
      skipRateLimit: true,
    });
    const payload = await response.json();
    expect(payload.results.map((item: { event: { id: string } }) => item.event.id)).toEqual(["late"]);
  });
});
