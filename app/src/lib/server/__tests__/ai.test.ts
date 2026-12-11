import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JSONSchema7 } from "ai";

const generateText = vi.fn();
vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  generateText: (options: unknown) => generateText(options),
}));

const { DEFAULT_AI_MODEL, describeAiError, generateJson } = await import("../ai");

const schema: JSONSchema7 = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false };

describe("generateJson", () => {
  beforeEach(() => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    vi.stubEnv("VERCEL_OIDC_TOKEN", "");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubEnv("WESTFIELDBUZZ_AI_MODEL", "");
    generateText.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("lets the AI SDK resolve auth (such as the Vercel OIDC header) without an env-var precheck", async () => {
    generateText.mockResolvedValue({ output: { ok: true } });
    expect(await generateJson({ system: "s", prompt: "p", schema, timeoutMs: 1000, reasoning: "low" })).toEqual({ ok: true });
    const options = generateText.mock.calls[0]![0];
    expect(options).toMatchObject({ model: DEFAULT_AI_MODEL, system: "s", prompt: "p", reasoning: "low" });
    expect(options.tools).toBeUndefined();
    expect(options.providerOptions).toBeUndefined();
    expect(options.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it("passes request-scoped Gateway BYOK credentials when OPENAI_API_KEY is set for an openai/* model", async () => {
    vi.stubEnv("OPENAI_API_KEY", "  sk-test-12345  ");
    generateText.mockResolvedValue({ output: { ok: true } });
    await generateJson({ prompt: "p", schema, timeoutMs: 1000 });
    const options = generateText.mock.calls[0]![0];
    expect(options.model).toBe("openai/gpt-6-luna");
    expect(options.providerOptions).toEqual({
      gateway: {
        byok: {
          openai: [{ apiKey: "sk-test-12345" }],
        },
      },
    });
  });

  it("omits OpenAI BYOK credentials when a non-OpenAI model is configured", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-test-12345");
    vi.stubEnv("WESTFIELDBUZZ_AI_MODEL", "anthropic/claude-haiku-5.5");
    generateText.mockResolvedValue({ output: { ok: true } });
    await generateJson({ prompt: "p", schema, timeoutMs: 1000 });
    const options = generateText.mock.calls[0]![0];
    expect(options.model).toBe("anthropic/claude-haiku-5.5");
    expect(options.providerOptions).toBeUndefined();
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

  it("logs failed model calls once with redacted keys and rethrows", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    generateText.mockRejectedValue(new Error("Upstream rejected key sk-proj-secret123"));
    await expect(generateJson({ prompt: "p", schema, timeoutMs: 1000 })).rejects.toThrow(/Upstream rejected/);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain("[ai] openai/gpt-6-luna call failed:");
    expect(warn.mock.calls[0]![0]).not.toContain("sk-proj-secret123");
    expect(describeAiError(new Error("bad sk-abc_123"))).toBe("bad [redacted]");
  });
});
