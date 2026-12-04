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
 * The one way this app calls a language model: Vercel AI Gateway, structured
 * JSON out. On Vercel the gateway authenticates with the deployment's OIDC
 * token (the SDK reads it from the request) and bills the Vercel account, so
 * there is no provider key to manage. Locally, set AI_GATEWAY_API_KEY or run
 * `vercel env pull`; without either, calls throw and every caller degrades.
 *
 * Callers validate the returned value themselves; this only promises it
 * parsed against the schema. Errors and timeouts are logged, then thrown.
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
  /** Lower is faster. Search requests go low; ingestion keeps the default. */
  reasoning?: "minimal" | "low";
}

export type GenerateJson = (input: GenerateJsonInput) => Promise<unknown>;

export function aiModel(): string {
  return process.env.WESTFIELDBUZZ_AI_MODEL || DEFAULT_AI_MODEL;
}

export const generateJson: GenerateJson = async (input) => {
  const model = aiModel();
  try {
    const { output } = await generateText({
      model,
      system: input.system,
      prompt: input.prompt,
      output: Output.object({ schema: jsonSchema(input.schema) }),
      ...(input.webSearch
        ? { tools: { web_search: gateway.tools.perplexitySearch() }, stopWhen: isStepCount(6) }
        : {}),
      ...(input.reasoning ? { reasoning: input.reasoning } : {}),
      abortSignal: AbortSignal.timeout(input.timeoutMs),
      maxRetries: 1,
    });
    return output;
  } catch (error) {
    // Callers turn failures into quiet fallbacks, so this is the one place the cause is visible.
    console.warn(`[ai] ${model} call failed: ${describeAiError(error)}`);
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
  return error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200);
}
