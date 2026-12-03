import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JSONSchema7 } from "ai";

const generateText = vi.fn();
vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  generateText: (options: unknown) => generateText(options),
}));

const { AiUnavailableError, DEFAULT_AI_MODEL, generateJson } = await import("../ai");

const schema: JSONSchema7 = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false };

describe("generateJson", () => {
  beforeEach(() => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    vi.stubEnv("VERCEL_OIDC_TOKEN", "");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("WESTFIELDBUZZ_AI_MODEL", "");
    generateText.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("fails fast without calling the gateway when no credentials exist", async () => {
    await expect(generateJson({ prompt: "p", schema, timeoutMs: 1000 })).rejects.toBeInstanceOf(AiUnavailableError);
    expect(generateText).not.toHaveBeenCalled();
  });

  it("calls the default model through the gateway and returns the structured output", async () => {
    vi.stubEnv("VERCEL", "1");
    generateText.mockResolvedValue({ output: { ok: true } });
    expect(await generateJson({ system: "s", prompt: "p", schema, timeoutMs: 1000, reasoning: "low" })).toEqual({ ok: true });
    const options = generateText.mock.calls[0]![0];
    expect(options).toMatchObject({ model: DEFAULT_AI_MODEL, system: "s", prompt: "p", reasoning: "low" });
    expect(options.tools).toBeUndefined();
    expect(options.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it("adds a web search tool only when asked, and honors a model override", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "k");
    vi.stubEnv("WESTFIELDBUZZ_AI_MODEL", "openai/gpt-6.1-terra");
    generateText.mockResolvedValue({ output: { ok: true } });
    await generateJson({ prompt: "p", schema, timeoutMs: 1000, webSearch: true });
    const options = generateText.mock.calls[0]![0];
    expect(options.model).toBe("openai/gpt-6.1-terra");
    expect(Object.keys(options.tools)).toEqual(["web_search"]);
    expect(options.stopWhen).toBeDefined();
  });
});
