import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JSONSchema7 } from "ai";

const generateText = vi.fn();
vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  generateText: (options: unknown) => generateText(options),
}));

const { DEFAULT_AI_MODEL, generateJson } = await import("../ai");

const schema: JSONSchema7 = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false };

describe("generateJson", () => {
  beforeEach(() => {
    vi.stubEnv("WESTFIELDBUZZ_AI_MODEL", "");
    generateText.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("calls the gateway even with no credential env vars, since on Vercel the OIDC token arrives on the request", async () => {
    generateText.mockResolvedValue({ output: { ok: true } });
    expect(await generateJson({ prompt: "p", schema, timeoutMs: 1000 })).toEqual({ ok: true });
    expect(generateText).toHaveBeenCalledOnce();
  });

  it("logs the cause of a failed call and rethrows it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failure = new Error("Unauthenticated request to AI Gateway");
    generateText.mockRejectedValue(failure);
    await expect(generateJson({ prompt: "p", schema, timeoutMs: 1000 })).rejects.toBe(failure);
    expect(warn).toHaveBeenCalledWith(`[ai] ${DEFAULT_AI_MODEL} call failed: Unauthenticated request to AI Gateway`);
    warn.mockRestore();
  });

  it("calls the default model through the gateway and returns the structured output", async () => {
    generateText.mockResolvedValue({ output: { ok: true } });
    expect(await generateJson({ system: "s", prompt: "p", schema, timeoutMs: 1000, reasoning: "low" })).toEqual({ ok: true });
    const options = generateText.mock.calls[0]![0];
    expect(options).toMatchObject({ model: DEFAULT_AI_MODEL, system: "s", prompt: "p", reasoning: "low" });
    expect(options.tools).toBeUndefined();
    expect(options.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it("adds a web search tool only when asked, and honors a model override", async () => {
    vi.stubEnv("WESTFIELDBUZZ_AI_MODEL", "openai/gpt-6.1-terra");
    generateText.mockResolvedValue({ output: { ok: true } });
    await generateJson({ prompt: "p", schema, timeoutMs: 1000, webSearch: true });
    const options = generateText.mock.calls[0]![0];
    expect(options.model).toBe("openai/gpt-6.1-terra");
    expect(Object.keys(options.tools)).toEqual(["web_search"]);
    expect(options.stopWhen).toBeDefined();
  });
});
