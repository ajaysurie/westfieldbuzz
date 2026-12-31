import { NextResponse } from "next/server";
import {
  MAX_SEARCH_QUERY_LENGTH,
  mentionsCategory,
  sanitizeSearchQuery,
  validateSearchIntent,
  type SearchIntent,
} from "@/lib/search/event-intent";
import {
  defaultQueryWindow,
  hardBoundsMatch,
  queryWindowForIntent,
  type EventQueryWindow,
  type EventRepository,
  type SearchableEvent,
  type SearchFactName,
} from "@/lib/search/event-retrieval";
import { hasEnded } from "@/lib/events/upcoming";
import { rankEvents, type RankedEvent } from "@/lib/search/event-ranking";
import { explainMatch, resultLabel } from "@/lib/search/event-explanations";
import type {
  EventSearchFailure,
  EventSearchResponse,
  EventSearchSuccess,
} from "@/lib/search/search-contract";
import {
  createIntentParser,
  parseIntentResilient,
  type IntentParser,
} from "@/lib/server/event-intent-parser";
import { createFirestoreEventRepository } from "@/lib/server/event-query/firestore-event-repository";
import { applyPreferenceDefaults } from "@/lib/preference-defaults";
import { validatePreferences } from "@/lib/server/account/preferences";
import type { GenerateJson } from "@/lib/server/ai";
import { collapseSeries, describeIntent, matchEventsWithModel } from "@/lib/server/search-matcher";
import {
  allowEventSearchIngress,
  consumeEventSearchQuota,
} from "@/lib/server/search-rate-limit";

const MAX_BODY_BYTES = 16_384;

interface SearchDependencies {
  repository?: EventRepository;
  parser?: IntentParser;
  now?: Date;
  skipRateLimit?: boolean;
  /** Test seam for every model call (parser, matcher, narrative). */
  generate?: GenerateJson;
  ingressLimiter?: (request: Request, now: Date) => Promise<boolean>;
  quotaLimiter?: (request: Request, now: Date) => Promise<boolean>;
}

function jsonFailure(
  code: EventSearchFailure["error"]["code"],
  message: string,
  status: number,
  extra: Pick<EventSearchFailure, "intent" | "fallbackUsed"> = {}
) {
  return NextResponse.json<EventSearchFailure>(
    { ok: false, error: { code, message }, ...extra },
    { status }
  );
}

async function readBoundedBody(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/** Tappable follow-ups for an empty result; each one is sent as a refinement. */
function noMatchSuggestions(intent: SearchIntent): string[] {
  const suggestions: string[] = [];
  if (intent.dateWindow) suggestions.push("Any day");
  if (intent.budget) suggestions.push("Any price");
  if (intent.partyAges.length) suggestions.push("Any age");
  if (intent.environment) suggestions.push("Indoors or outdoors");
  if (intent.maxDriveMinutes != null) suggestions.push("Any distance");
  if (intent.towns.length) suggestions.push("Any town");
  if (intent.timeOfDay.length) suggestions.push("Any time");
  return suggestions.slice(0, 3);
}

function requestedFacts(intent: SearchIntent): Array<[SearchFactName, string]> {
  const requested: Array<[SearchFactName, string]> = [];
  if (intent.partyAges.length) requested.push(["age", "age suitability"]);
  if (intent.budget) requested.push(["cost", "price"]);
  if (intent.environment) requested.push(["environment", "indoor/outdoor setting"]);
  if (intent.registration) requested.push(["registration", "registration details"]);
  if (intent.accessibility.length) requested.push(["accessibility", "accessibility"]);
  if (intent.maxDriveMinutes != null) requested.push(["travelTime", "travel time"]);
  return requested;
}

function unresolvedConstraints(intent: SearchIntent, events: Awaited<ReturnType<EventRepository["listPublishedEvents"]>>): string[] {
  // With no events in bounds there is nothing unverified to report.
  if (!events.length) return [];
  return requestedFacts(intent)
    .filter(([fact]) => !events.some((event) => event.factEvidence[fact] === "known"))
    .map(([, label]) => `We do not yet have verified ${label} for these events.`);
}

/**
 * Events for the parsed intent's window, reusing the default-window prefetch
 * when it already covers that window completely (it was not truncated).
 */
async function eventsForWindow(
  repository: EventRepository,
  window: EventQueryWindow,
  prefetch: { window: EventQueryWindow; events: Promise<SearchableEvent[]> } | null
): Promise<SearchableEvent[]> {
  if (prefetch && window.from >= prefetch.window.from && window.to <= prefetch.window.to) {
    const events = await prefetch.events;
    if (events.length < prefetch.window.limit) return events;
  }
  return repository.listPublishedEvents(window);
}

/** Charge the per-client and daily model quota; a response means stop. */
async function rejectOverQuota(
  request: Request,
  now: Date,
  dependencies: SearchDependencies
): Promise<NextResponse<EventSearchFailure> | null> {
  if (dependencies.skipRateLimit) return null;
  try {
    const allowed = await (dependencies.quotaLimiter ?? consumeEventSearchQuota)(request, now);
    return allowed
      ? null
      : jsonFailure("rate_limited", "Too many searches. Please wait and try again.", 429);
  } catch {
    return jsonFailure(
      "inventory_unavailable",
      "Search is temporarily unavailable. Browse the calendar or try again shortly.",
      503
    );
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export async function handleEventSearch(
  request: Request,
  dependencies: SearchDependencies = {}
): Promise<NextResponse<EventSearchResponse>> {
  const startedAt = Date.now();
  const contentLengthHeader = request.headers.get("content-length");
  const contentLength = contentLengthHeader == null ? 0 : Number(contentLengthHeader);
  if (!Number.isFinite(contentLength) || contentLength > MAX_BODY_BYTES) {
    return jsonFailure("request_too_large", "That search request is too large.", 413);
  }
  const now = dependencies.now ?? new Date();
  if (!dependencies.skipRateLimit) {
    try {
      const allowed = await (dependencies.ingressLimiter ?? allowEventSearchIngress)(request, now);
      if (!allowed) {
        return jsonFailure("rate_limited", "Too many searches. Please wait and try again.", 429);
      }
    } catch {
      return jsonFailure(
        "inventory_unavailable",
        "Search is temporarily unavailable. Browse the calendar or try again shortly.",
        503
      );
    }
  }

  let bodyText: string;
  try {
    const boundedBody = await readBoundedBody(request);
    if (boundedBody == null) {
      return jsonFailure("request_too_large", "That search request is too large.", 413);
    }
    bodyText = boundedBody;
  } catch {
    return jsonFailure("invalid_request", "The search request could not be read.", 400);
  }
  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return jsonFailure("invalid_request", "Send a valid JSON search request.", 400);
  }
  if (!isObject(body)) {
    return jsonFailure("invalid_request", "Send a valid search request.", 400);
  }

  const structuredExecution = body.mode === "structured";
  let query = "";
  let intent: SearchIntent;
  let appliedPreferenceFields: string[] = [];
  let fallbackUsed = false;
  let parserWarning: EventSearchSuccess["parserWarning"];
  const repository = dependencies.repository ?? createFirestoreEventRepository();
  let prefetch: { window: EventQueryWindow; events: Promise<SearchableEvent[]> } | null = null;
  let parseMs = 0;

  if (structuredExecution) {
    const validatedIntent = validateSearchIntent(body.intent);
    if (!validatedIntent) {
      return jsonFailure("invalid_request", "The saved search state is not valid.", 400);
    }
    intent = validatedIntent;
    const rejected = await rejectOverQuota(request, now, dependencies);
    if (rejected) return rejected;
  } else {
    if (typeof body.query !== "string") {
      return jsonFailure("invalid_request", "A search sentence is required.", 400);
    }
    if (body.query.length > MAX_SEARCH_QUERY_LENGTH) {
      return jsonFailure(
        "invalid_request",
        `Keep the search under ${MAX_SEARCH_QUERY_LENGTH} characters.`,
        400
      );
    }
    query = sanitizeSearchQuery(body.query);
    if (!query) return jsonFailure("invalid_request", "A search sentence is required.", 400);

    let priorIntent: SearchIntent | null = null;
    if (body.intent != null) {
      priorIntent = validateSearchIntent(body.intent);
      if (!priorIntent) {
        return jsonFailure("invalid_request", "The previous search state is not valid.", 400);
      }
    }

    const rejected = await rejectOverQuota(request, now, dependencies);
    if (rejected) return rejected;

    // Most searches fall inside the default window, so load it while the
    // model parses the sentence instead of after.
    const window = defaultQueryWindow(now);
    prefetch = { window, events: repository.listPublishedEvents(window) };
    prefetch.events.catch(() => { /* surfaced by eventsForWindow if used */ });

    const parseStartedAt = Date.now();
    const parsed = await parseIntentResilient({
      query,
      priorIntent,
      now,
      parser: dependencies.parser ?? createIntentParser(dependencies.generate),
    });
    parseMs = Date.now() - parseStartedAt;
    intent = parsed.intent;
    fallbackUsed = parsed.fallbackUsed;
    parserWarning = parsed.parserWarning;

    // Saved household preferences fill only the constraints a new search left
    // unstated. A follow-up already carries them, and filling them again would
    // undo "Any town" or a removed chip. Sent by the signed-in client;
    // malformed input is ignored, not fatal, because personalization is never
    // worth failing a search over.
    if (body.preferences != null && !priorIntent) {
      const preferences = validatePreferences(body.preferences);
      const personalized = applyPreferenceDefaults(intent, preferences);
      intent = personalized.intent;
      appliedPreferenceFields = personalized.appliedFields;
    }
  }

  const retrieveStartedAt = Date.now();
  let events;
  try {
    events = await eventsForWindow(repository, queryWindowForIntent(intent, now), prefetch);
  } catch {
    return jsonFailure(
      "inventory_unavailable",
      "Event inventory is temporarily unavailable. Browse the calendar or try again shortly.",
      503,
      { intent, fallbackUsed }
    );
  }

  // Objective bounds only: dates, town, status, exclusions. The model then
  // judges semantic fit (music, free, kids) from each event's own text,
  // because structured fact fields are absent from most of the corpus.
  const retrieveMs = Date.now() - retrieveStartedAt;
  const matchStartedAt = Date.now();
  const eligible = events.filter(
    (event) =>
      hardBoundsMatch(event, intent) &&
      !hasEnded({ date: new Date(event.date), endDate: event.endDate ? new Date(event.endDate) : null }, now)
  );
  const unresolved = unresolvedConstraints(intent, eligible);

  // With only dates, times, or towns left after a chip is removed, every
  // eligible event fits. Asked to judge that, the model sometimes returned none.
  const needsJudgment = eligible.length > 0 && (query !== "" || describeIntent(intent).length > 0);
  const modelMatch = needsJudgment
    ? await matchEventsWithModel({
        query,
        intent,
        candidates: eligible,
        generate: dependencies.generate,
      })
    : null;
  // Without the model there is no judge of fit, so say so and keep only events
  // on the subject. A keyword in the title always counts; one in the description
  // counts only when no category was recognized to say what the request is about.
  if (needsJudgment && !modelMatch) fallbackUsed = true;
  const onSubject = ({ event, contributions }: RankedEvent) => {
    if (contributions.includes("keyword-title")) return true;
    if (intent.categories.length) {
      return intent.categories.some(
        (category) => category === event.category || mentionsCategory(category, `${event.title} ${event.description}`)
      );
    }
    return !intent.keywords.length || contributions.includes("keyword-description");
  };

  const rankedItems = modelMatch
    ? modelMatch.matches.slice(0, 50).map((item, index) => ({
        event: item.event,
        rank: index + 1,
        label: resultLabel(index),
        reason: item.reason,
      }))
    : rankEvents(collapseSeries(eligible), intent, now)
        .filter(onSubject)
        .slice(0, 50)
        .map((item, index) => ({
          event: item.event,
          rank: index + 1,
          label: resultLabel(index),
          reason: explainMatch(item, intent),
        }));

  const narrative = structuredExecution ? null : modelMatch?.narrative;
  const matchMs = Date.now() - matchStartedAt;
  const response: EventSearchSuccess = {
    ok: true,
    query,
    intent,
    results: rankedItems,
    fallbackUsed,
    ...(parserWarning ? { parserWarning } : {}),
    ...(appliedPreferenceFields.length ? { appliedPreferenceFields } : {}),
    ...(narrative ? { narrative } : {}),
    ambiguities: intent.ambiguities,
    suggestions: rankedItems.length ? [] : noMatchSuggestions(intent),
    unresolvedConstraints: unresolved,
    meta: {
      // What was actually checked: the events in bounds, or the subset the
      // model was shown. Not events.length, the whole prefetched window.
      candidateCount: modelMatch ? modelMatch.checkedCount : eligible.length,
      matchedCount: rankedItems.length,
      durationMs: Date.now() - startedAt,
      timings: { parseMs, retrieveMs, matchMs },
    },
  };
  return NextResponse.json(response, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
