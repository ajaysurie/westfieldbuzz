import { describe, expect, it, vi } from "vitest";
import { emptySearchIntent } from "../event-intent";
import { createIntentParser, parseIntentResilient } from "@/lib/server/event-intent-parser";
import { AiUnavailableError, type GenerateJson } from "@/lib/server/ai";

const NOW = new Date("2026-08-19T16:00:00.000Z");

describe("event intent parser", () => {
  it("asks for the strict intent schema at minimal reasoning and accepts validated JSON", async () => {
    const intent = emptySearchIntent();
    intent.categories = ["Music"];
    const generate = vi.fn<GenerateJson>(async () => intent);
    const parsed = await createIntentParser(generate).parse({ query: "music", priorIntent: null, now: NOW });
    expect(parsed.categories).toEqual(["Music"]);
    const call = generate.mock.calls[0]![0];
    expect(call.reasoning).toBe("minimal");
    expect(call.prompt).toContain("music");
    expect(call.system).toContain(NOW.toISOString());
    expect(call.schema).toMatchObject({ type: "object", additionalProperties: false });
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

  it("is useful when the AI Gateway is not configured", async () => {
    const parser = createIntentParser(async () => { throw new AiUnavailableError(); });
    const parsed = await parseIntentResilient({ query: "not sports Sunday", priorIntent: null, now: NOW, parser });
    expect(parsed.fallbackUsed).toBe(true);
    expect(parsed.parserWarning).toBe("model-unavailable");
    expect(parsed.intent.exclusions.categories).toContain("Sports & Recreation");
  });
});
