import { describe, expect, it, vi } from "vitest";
import { collapseSeries, matchEventsWithModel, selectPromptCandidates } from "../search-matcher";
import { emptySearchIntent } from "@/lib/search/event-intent";
import type { SearchableEvent } from "@/lib/search/event-retrieval";
import type { GenerateJson } from "@/lib/server/ai";

function candidate(id: string, title: string): SearchableEvent {
  return {
    id,
    title,
    description: `About ${title}`,
    date: "2026-09-19T23:00:00.000Z",
    endDate: null,
    location: "Venue",
    town: "Westfield",
    category: "Entertainment",
    status: "scheduled",
    availability: "available",
    publicationStatus: "published",
    freshnessStatus: "current",
    sourceUrl: "https://example.com",
    sourceId: "src",
    lastVerifiedAt: "2026-09-14T00:00:00.000Z",
    tags: [],
    minAge: null,
    maxAge: null,
    costAmount: null,
    isFree: null,
    environment: null,
    registration: null,
    accessibility: [],
    driveMinutes: null,
    factEvidence: {},
  };
}

/** A model that answers with `payload`, recording what it was asked. */
function model(payload: unknown) {
  return vi.fn<GenerateJson>(async () => payload);
}

const candidates = [candidate("a", "Jazz Night"), candidate("b", "Book Sale")];

describe("selectPromptCandidates", () => {
  const many = Array.from({ length: 70 }, (_, index) => candidate(`e${index}`, `Library program ${index}`));
  many[65] = candidate("halloween", "Halloween Parade");
  many[66] = { ...candidate("family", "Pumpkin Patch"), category: "Family & Kids" };

  it("keeps late matches that date order alone would cut", () => {
    const chosen = selectPromptCandidates(many, { keywords: ["Halloween"], categories: ["Family & Kids"] }, 60);
    expect(chosen).toHaveLength(60);
    expect(chosen.map((event) => event.id)).toContain("halloween");
    expect(chosen.map((event) => event.id)).toContain("family");
  });

  it("returns the chosen events in their original date order", () => {
    const chosen = selectPromptCandidates(many, { keywords: ["halloween"], categories: [] }, 60);
    const positions = chosen.map((event) => many.indexOf(event));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it("passes small candidate lists through unchanged", () => {
    expect(selectPromptCandidates(candidates, { keywords: ["zzz"], categories: [] }, 60)).toBe(candidates);
  });

  it("ranks a later keyword match above earlier category-only matches", () => {
    const concerts = Array.from({ length: 70 }, (_, index) => ({ ...candidate(`c${index}`, `Concert ${index}`), category: "Music" as const }));
    const halloween = { ...candidate("halloween-show", "Halloween Show"), category: "Entertainment" as const };
    const chosen = selectPromptCandidates([...concerts, halloween], { keywords: ["halloween"], categories: ["Music"] }, 60);
    expect(chosen.map((event) => event.id)).toContain("halloween-show");
  });

  it("finds events that use the category's words under another label", () => {
    const concert = { ...candidate("concert", "Concert: Rhonda Denet"), category: "Community" as const };
    const chosen = selectPromptCandidates([...many.slice(0, 60), concert], { keywords: [], categories: ["Music"] }, 60);
    expect(chosen.map((event) => event.id)).toContain("concert");
  });

  it("finds events by the words inside a keyword phrase", () => {
    const watercolor = candidate("watercolor", "Art Class: Watercolor");
    const chosen = selectPromptCandidates([...many.slice(0, 60), watercolor], { keywords: ["art classes"], categories: [] }, 60);
    expect(chosen.map((event) => event.id)).toContain("watercolor");
  });

  it("matches keywords only in text the model is shown", () => {
    const hidden = Array.from({ length: 60 }, (_, index) => ({
      ...candidate(`hidden${index}`, `Program ${index}`),
      description: `${"x".repeat(300)} halloween`,
      tags: ["halloween"],
    }));
    const visible = candidate("visible", "Halloween Parade");
    const chosen = selectPromptCandidates([...hidden, visible], { keywords: ["halloween"], categories: [] }, 60);
    expect(chosen.map((event) => event.id)).toContain("visible");
  });
});

describe("collapseSeries", () => {
  it("keeps the next date of a repeating program and separate towns apart", () => {
    const first = candidate("first", "Yoga Storytime");
    const repeat = { ...candidate("repeat", "Yoga Storytime"), date: "2026-09-26T23:00:00.000Z" };
    const elsewhere = { ...candidate("elsewhere", "Yoga Storytime"), town: "Chatham" };
    expect(collapseSeries([first, repeat, elsewhere]).map((event) => event.id)).toEqual(["first", "elsewhere"]);
  });

  it("keeps dates of one series that describe different events", () => {
    const dogMan = { ...candidate("dog-man", "Family Movie Night"), description: "We will be watching Dog Man." };
    const mario = { ...candidate("mario", "Family Movie Night"), description: "We will be watching Super Mario." };
    expect(collapseSeries([dogMan, mario]).map((event) => event.id)).toEqual(["dog-man", "mario"]);
  });
});

describe("matchEventsWithModel", () => {
  it("unlinks a citation that spans a whole sentence instead of the event name", async () => {
    const generate = model({
      matches: ["1"], reasons: [{ eventId: "1", reason: "jazz" }],
      narrative: [
        { text: "For live music this Friday night, check out Jazz Night at the Rialto downtown.", eventId: "1" },
      ],
    });
    const result = await matchEventsWithModel({ query: "q", intent: emptySearchIntent(), candidates, generate });
    expect(result?.narrative).toEqual([
      { text: "For live music this Friday night, check out Jazz Night at the Rialto downtown." },
    ]);
  });

  it("asks for low reasoning so search stays fast", async () => {
    const generate = model({ matches: [], reasons: [], narrative: [] });
    await matchEventsWithModel({ query: "q", intent: emptySearchIntent(), candidates, generate });
    expect(generate.mock.calls[0]![0]).toMatchObject({ reasoning: "low" });
  });

  it("returns grounded matches in model order with reasons", async () => {
    const generate = model({
      matches: ["2", "1"], reasons: [
        { eventId: "2", reason: "weekend book sale fits browsing" },
        { eventId: "1", reason: "evening jazz for a night out" },
      ],
      narrative: [{ text: "The ", eventId: null }, { text: "book sale", eventId: "2" }, { text: " is the easy pick.", eventId: null }],
    });
    const result = await matchEventsWithModel({ query: "q", intent: emptySearchIntent(), candidates, generate });
    expect(result?.matches.map((m) => m.event.id)).toEqual(["b", "a"]);
    expect(result?.matches[0].reason).toContain("book sale");
    expect(result?.narrative?.[1]).toMatchObject({ eventId: "b" });
  });

  it("describes a match without a written reason in the listing's own words", async () => {
    const generate = model({ matches: ["1", "2"], reasons: [{ eventId: "1", reason: "evening jazz" }, { eventId: "2", reason: " " }], narrative: [] });
    const result = await matchEventsWithModel({ query: "q", intent: emptySearchIntent(), candidates, generate });
    expect(result?.matches.map((match) => match.reason)).toEqual(["evening jazz", "About Book Sale"]);
  });

  it("treats an answer made only of unknown ids as a failure", async () => {
    const generate = model({ matches: ["zzz"], reasons: [{ eventId: "zzz", reason: "invented" }], narrative: [] });
    expect(await matchEventsWithModel({ query: "q", intent: emptySearchIntent(), candidates, generate })).toBeNull();
  });

  it("keeps the good matches when one id is repeated or unknown", async () => {
    const generate = model({
      matches: ["1", "1", "99", "2"], reasons: [
        { eventId: "1", reason: "one" },
        { eventId: "1", reason: "two" },
        { eventId: "99", reason: "invented" },
        { eventId: "2", reason: "three" },
      ],
      narrative: [],
    });
    const result = await matchEventsWithModel({ query: "q", intent: emptySearchIntent(), candidates, generate });
    expect(result?.matches.map((match) => [match.event.id, match.reason])).toEqual([["a", "one"], ["b", "three"]]);
  });

  it("tells the model which unpriced listings are library programs", async () => {
    const generate = model({ matches: [], reasons: [], narrative: [] });
    const library = { ...candidate("lib", "Concert"), location: "Rotunda", sourceUrl: "https://summitlibrary.libcal.com/event/1" };
    await matchEventsWithModel({ query: "free music", intent: emptySearchIntent(), candidates: [library, candidate("paid", "Orchestra"), { ...library, id: "fee", title: "Workshop", isFree: false }], generate });
    const lines = generate.mock.calls[0]![0].prompt.split("\n").filter((line) => line.startsWith("id="));
    expect(lines[0]).toContain("free (public library)");
    expect(lines[1]).toContain("cost unknown");
    expect(lines[2]).toContain("paid, price not listed");
  });

  it("tells the model what was understood earlier when the request is only a follow-up", async () => {
    const generate = model({ matches: [], reasons: [], narrative: [] });
    const intent = { ...emptySearchIntent(), categories: ["Music" as const], keywords: ["jazz"], partyAges: [5] };
    await matchEventsWithModel({ query: "What about Saturday?", intent, candidates, generate });
    const { prompt } = generate.mock.calls[0]![0];
    expect(prompt).toContain("Subject: jazz");
    expect(prompt).toContain("Kind of event: Music");
    expect(prompt).toContain("Ages going: 5");
  });

  it("accepts an empty matches list as a real answer, with no narrative", async () => {
    const result = await matchEventsWithModel({ query: "q", intent: emptySearchIntent(), candidates, generate: model({ matches: [], reasons: [], narrative: [] }) });
    expect(result?.matches).toEqual([]);
    expect(result?.narrative).toBeNull();
  });

  it("returns null with no candidates, and when the model call fails", async () => {
    const failing = vi.fn<GenerateJson>(async () => { throw new Error("gateway down"); });
    expect(await matchEventsWithModel({ query: "q", intent: emptySearchIntent(), candidates: [], generate: failing })).toBeNull();
    expect(failing).not.toHaveBeenCalled();
    expect(await matchEventsWithModel({ query: "q", intent: emptySearchIntent(), candidates, generate: failing })).toBeNull();
  });

  it("drops a narrative that cites an unmatched event but keeps matches", async () => {
    const generate = model({
      matches: ["1"], reasons: [{ eventId: "1", reason: "fits" }],
      narrative: [{ text: "Book Sale", eventId: "2" }],
    });
    const result = await matchEventsWithModel({ query: "q", intent: emptySearchIntent(), candidates, generate });
    expect(result?.matches).toHaveLength(1);
    expect(result?.narrative).toBeNull();
  });
});
