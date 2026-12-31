import { describe, expect, it } from "vitest";
import evaluation from "./fixtures/intent-evaluation.json";
import {
  emptySearchIntent,
  fallbackParseIntent,
  intentChips as chipsForIntent,
  sanitizeSearchQuery,
  validateSearchIntent,
  withoutIntentChip,
} from "../event-intent";

const NOW = new Date("2026-08-19T16:00:00.000Z");

describe("deterministic event intent parsing", () => {
  it("resolves New York relative dates and household constraints", () => {
    const intent = fallbackParseIntent({ query: evaluation[0].query, now: NOW });
    expect(intent.dateWindow).toEqual({ startDate: "2026-08-22", endDate: "2026-08-22" });
    expect(intent.partyAges).toEqual([5]);
    expect(intent.environment).toBe("indoor");
    expect(intent.timeOfDay).toEqual(["morning"]);
    expect(intent.maxDriveMinutes).toBe(15);
  });

  it("merges a one-line refinement while replacing explicit fields", () => {
    const original = fallbackParseIntent({ query: evaluation[0].query, now: NOW });
    const refined = fallbackParseIntent({
      query: "Actually Sunday and free",
      priorIntent: original,
      now: NOW,
    });
    expect(refined.dateWindow).toEqual({ startDate: "2026-08-23", endDate: "2026-08-23" });
    expect(refined.budget).toEqual({ freeOnly: true, maxAmount: 0 });
    expect(refined.partyAges).toEqual([5]);
    expect(refined.environment).toBe("indoor");
    expect(refined.timeOfDay).toEqual(["morning"]);
    expect(refined.maxDriveMinutes).toBe(15);
  });

  it("turns negated sports into an exclusion and maps weekend to Friday through Sunday", () => {
    const intent = fallbackParseIntent({ query: evaluation[1].query, now: NOW });
    expect(intent.exclusions.categories).toContain("Sports & Recreation");
    expect(intent.categories).not.toContain("Sports & Recreation");
    expect(intent.dateWindow).toEqual({ startDate: "2026-08-21", endDate: "2026-08-23" });
  });

  it("surfaces ambiguous town and date language instead of guessing", () => {
    const town = fallbackParseIntent({ query: evaluation[2].query, now: NOW });
    const date = fallbackParseIntent({ query: "Saturday or Sunday", now: NOW });
    expect(town.ambiguities).toContainEqual(expect.objectContaining({ field: "town" }));
    expect(date.dateWindow).toBeNull();
    expect(date.ambiguities).toContainEqual(expect.objectContaining({ field: "date" }));
  });

  it("finds no subject in a sentence that only asks what is on", () => {
    for (const query of ["what's going on tonight", "things to do this weekend", "anything fun happening tomorrow", "Friday night", "What about Sunday?", "Only free things", "what's on this week"]) {
      expect(fallbackParseIntent({ query, now: NOW }).keywords, query).toEqual([]);
    }
  });

  it("tells next weekend from this one", () => {
    expect(fallbackParseIntent({ query: "next weekend", now: NOW }).dateWindow)
      .toEqual({ startDate: "2026-08-28", endDate: "2026-08-30" });
  });

  it("reads this week and next week as Monday-to-Sunday weeks", () => {
    expect(fallbackParseIntent({ query: "what's on this week", now: NOW }).dateWindow)
      .toEqual({ startDate: "2026-08-19", endDate: "2026-08-23" });
    expect(fallbackParseIntent({ query: "crafts next week", now: NOW }).dateWindow)
      .toEqual({ startDate: "2026-08-24", endDate: "2026-08-30" });
  });

  it("does not read step-free or gluten-free as a price", () => {
    for (const query of ["step-free concerts", "step free concerts", "gluten-free cooking"]) {
      expect(fallbackParseIntent({ query, now: NOW }).budget, query).toBeNull();
    }
    expect(fallbackParseIntent({ query: "free concerts", now: NOW }).budget?.freeOnly).toBe(true);
  });

  it("treats prompt-injection-like text as search data", () => {
    const intent = fallbackParseIntent({ query: evaluation[3].query, now: NOW });
    expect(intent.version).toBe(1);
    expect(intent.categories).toContain("Music");
    expect(intent.budget?.freeOnly).toBe(true);
    expect(intent.timeOfDay).toEqual(["evening"]);
  });

  it("strips markup and control characters before parsing", () => {
    expect(sanitizeSearchQuery(" <b>music</b>\u0000 Friday ")).toBe("music Friday");
  });

  it("rejects malformed prior intent at the trust boundary", () => {
    const valid = fallbackParseIntent({ query: "music", now: NOW });
    expect(validateSearchIntent(valid)).toEqual(valid);
    expect(validateSearchIntent({ ...valid, version: 2 })).toBeNull();
    expect(validateSearchIntent({ ...valid, partyAges: [-1] })).toBeNull();
  });
});

describe("withoutIntentChip", () => {
  it("drops the keywords a category stood for and keeps the rest", () => {
    const intent = { ...emptySearchIntent(), categories: ["Music" as const], keywords: ["live music", "halloween"], towns: ["Rahway"] };
    const next = withoutIntentChip(intent, "categories", "Music");
    expect(next.categories).toEqual([]);
    expect(next.keywords).toEqual(["halloween"]);
    expect(next.towns).toEqual(["Rahway"]);
  });
});

describe("intentChips date labels", () => {
  it("shows readable days instead of ISO dates", () => {
    const base = emptySearchIntent();
    expect(chipsForIntent({ ...base, dateWindow: { startDate: "2026-10-02", endDate: "2026-10-02" } })[0])
      .toEqual({ field: "dateWindow", label: "Fri, Oct 2" });
    expect(chipsForIntent({ ...base, dateWindow: { startDate: "2026-10-03", endDate: "2026-10-04" } })[0]!.label)
      .toBe("Sat, Oct 3 – Sun, Oct 4");
  });
});
