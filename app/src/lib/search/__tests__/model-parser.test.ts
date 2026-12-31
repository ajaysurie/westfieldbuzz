import { describe, expect, it, vi } from "vitest";
import { emptySearchIntent } from "../event-intent";
import { createIntentParser, parseIntentResilient } from "@/lib/server/event-intent-parser";
import type { GenerateJson } from "@/lib/server/ai";

const NOW = new Date("2026-08-19T16:00:00.000Z");

describe("event intent parser", () => {
  it("asks for the strict intent schema with reasoning none and accepts validated JSON", async () => {
    const intent = emptySearchIntent();
    intent.categories = ["Music"];
    const generate = vi.fn<GenerateJson>(async () => intent);
    const parsed = await createIntentParser(generate).parse({ query: "music", priorIntent: null, now: NOW });
    expect(parsed.categories).toEqual(["Music"]);
    const call = generate.mock.calls[0]![0];
    expect(call.reasoning).toBe("none");
    expect(call.prompt).toContain("music");
    expect(call.system).toContain("Today is Wednesday 2026-08-19");
    expect(call.system).toContain('"This weekend" is 2026-08-21 to 2026-08-23');
    expect(call.schema).toMatchObject({ type: "object", additionalProperties: false });
  });

  it("gives the model the Eastern date in the evening, when UTC is already tomorrow", async () => {
    const generate = vi.fn<GenerateJson>(async () => emptySearchIntent());
    await createIntentParser(generate).parse({ query: "tonight", priorIntent: null, now: new Date("2027-01-01T01:30:00.000Z") });
    expect(generate.mock.calls[0]![0].system).toContain("Today is Thursday 2026-12-31 and the local time is 8:30 PM");
  });

  it("uses the deterministic dates when the model answers with a day already past", async () => {
    const parser = createIntentParser(async () => ({
      ...emptySearchIntent(),
      dateWindow: { startDate: "2026-01-01", endDate: "2026-01-01" },
    }));
    const parsed = await parseIntentResilient({ query: "tonight", priorIntent: null, now: new Date("2027-01-01T01:30:00.000Z"), parser });
    expect(parsed.intent.dateWindow).toEqual({ startDate: "2026-12-31", endDate: "2026-12-31" });
  });

  it("drops clarifying questions that offer nothing to choose", async () => {
    const real = { field: "date" as const, message: "Which day?", options: ["Saturday", "Sunday"] };
    const parser = createIntentParser(async () => ({
      ...emptySearchIntent(),
      ambiguities: [{ field: "town", message: "No town was specified.", options: [] }, real],
    }));
    const intent = await parser.parse({ query: "Saturday or Sunday", priorIntent: null, now: NOW });
    expect(intent.ambiguities).toEqual([real]);
  });

  it("falls back on invalid model output", async () => {
    const parser = createIntentParser(async () => "not an intent");
    const parsed = await parseIntentResilient({ query: "music Friday night", priorIntent: null, now: NOW, parser });
    expect(parsed.fallbackUsed).toBe(true);
    expect(parsed.parserWarning).toBe("model-invalid");
    expect(parsed.intent.categories).toContain("Music");
  });

  it("falls back when the model times out", async () => {
    const parser = createIntentParser(async () => {
      throw new DOMException("Timed out", "TimeoutError");
    });
    const parsed = await parseIntentResilient({ query: "free Saturday", priorIntent: null, now: NOW, parser });
    expect(parsed.fallbackUsed).toBe(true);
    expect(parsed.parserWarning).toBe("model-timeout");
    expect(parsed.intent.budget?.freeOnly).toBe(true);
  });

  it("is useful when the AI Gateway is unreachable", async () => {
    const parser = createIntentParser(async () => { throw new Error("AI Gateway authentication failed"); });
    const parsed = await parseIntentResilient({ query: "not sports Sunday", priorIntent: null, now: NOW, parser });
    expect(parsed.fallbackUsed).toBe(true);
    expect(parsed.parserWarning).toBe("model-unavailable");
    expect(parsed.intent.exclusions.categories).toContain("Sports & Recreation");
  });
});
