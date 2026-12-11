import { createOpenAI } from "@ai-sdk/openai";
import {
  gateway,
  generateText,
  isStepCount,
  jsonSchema,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  Output,
  type JSONSchema7,
} from "ai";

/**
 * The one way this app calls a language model: structured JSON out.
 * When OPENAI_API_KEY is set and an openai/* model is selected, calls go
 * straight to OpenAI via @ai-sdk/openai (no Vercel AI Gateway card required).
 * Otherwise calls route through Vercel AI Gateway (OIDC header on Vercel or
 * AI_GATEWAY_API_KEY locally).
 *
 * Callers validate the returned value themselves; this only promises it
 * parsed against the schema. Errors and timeouts throw.
 */

export const DEFAULT_AI_MODEL = "openai/gpt-6-luna";

export interface GenerateJsonInput {
  system?: string;
  prompt: string;
  /** Strict JSON Schema: every property required, nullable via a type union. */
  schema: JSONSchema7;
  timeoutMs: number;
  /** Let the model search the web before answering (ingestion discovery). */
  webSearch?: boolean;
  /** Lower is faster. Search intent uses none (gpt-6-luna rejects minimal); matching uses low. */
  reasoning?: "none" | "low";
}

export type GenerateJson = (input: GenerateJsonInput) => Promise<unknown>;

export function aiModel(): string {
  return process.env.WESTFIELDBUZZ_AI_MODEL || DEFAULT_AI_MODEL;
}

function resolveModelAndTools(modelId: string, webSearch?: boolean) {
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey && modelId.startsWith("openai/")) {
    const provider = createOpenAI({ apiKey: openaiKey });
    return {
      model: provider(modelId.slice("openai/".length)),
      tools: webSearch ? { web_search: provider.tools.webSearch() } : undefined,
    };
  }
  return {
    model: modelId,
    tools: webSearch ? { web_search: gateway.tools.perplexitySearch() } : undefined,
  };
}

export const generateJson: GenerateJson = async (input) => {
  const modelId = aiModel();
  const { model, tools } = resolveModelAndTools(modelId, input.webSearch);
  try {
    const { output } = await generateText({
      model,
      system: input.system,
      prompt: input.prompt,
      output: Output.object({ schema: jsonSchema(input.schema) }),
      ...(tools ? { tools, stopWhen: isStepCount(6) } : {}),
      ...(input.reasoning ? { reasoning: input.reasoning } : {}),
      abortSignal: AbortSignal.timeout(input.timeoutMs),
      maxRetries: 1,
    });
    return output;
  } catch (error) {
    // Callers turn failures into quiet fallbacks, so this is the one place the cause is visible.
    console.warn(`[ai] ${modelId} call failed: ${describeAiError(error)}`);
    throw error;
  }
};

/** True when the error is our own timeout firing. */
export function isTimeout(error: unknown): boolean {
  // AbortSignal.timeout rejects with a DOMException, which is not always an Error.
  const name = error != null && typeof error === "object" ? (error as { name?: unknown }).name : undefined;
  return name === "TimeoutError" || name === "AbortError";
}

/** True when the model answered but not in the requested shape. */
export function isInvalidOutput(error: unknown): boolean {
  return NoObjectGeneratedError.isInstance(error) || NoOutputGeneratedError.isInstance(error);
}

/** A short, log-safe description of a failed call. */
export function describeAiError(error: unknown): string {
  if (isTimeout(error)) return "timed out";
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/sk-[A-Za-z0-9_-]+/g, "[redacted]").slice(0, 200);
}
