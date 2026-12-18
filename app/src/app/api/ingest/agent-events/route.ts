import { NextResponse } from "next/server";
import { EVENT_CATEGORIES } from "@/lib/events/types";
import { getAdminDb } from "@/lib/server/firebase-admin";
import { authorizeAgentIngest } from "@/lib/server/ingestion/agent-auth";
import { AGENT_PUSHES, parseAgentSource, type AgentSource } from "@/lib/server/ingestion/agent-source";
import { reconcileSource } from "@/lib/server/ingestion/firestore-repository";
import {
  createFirebaseImageStore,
  storeInstagramImage,
  type ImageStore,
  type StoredImageResult,
} from "@/lib/server/ingestion/instagram-images";
import { checkLocation } from "@/lib/server/ingestion/location-guard";
import { parseSourceDateTime } from "@/lib/server/ingestion/time";
import type { SourceObservation } from "@/lib/server/ingestion/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Image copies are fetched inside the request; see IMAGE_BUDGET_MS.
export const maxDuration = 60;

const TIMEZONE = "America/New_York";
const MAX_EVENTS_PER_REQUEST = 100;
const MAX_PAST_DAYS = 14;
const MAX_FUTURE_DAYS = 366;
const MAX_EVENT_HOURS = 72;
const MAX_IMAGE_URL_LENGTH = 2000;
const IMAGE_CONCURRENCY = 4;
// Posts not reached within this budget keep their events and get an image on
// a later push, so one slow CDN never blocks the calendar.
const IMAGE_BUDGET_MS = 20_000;

interface DroppedEvent {
  index: number;
  title: string;
  reason: string;
}

/** An event kept without an image, and why. */
type ImageFailure = DroppedEvent;

interface ValidEvent {
  kind: AgentSource["kind"];
  observation: SourceObservation;
  /** Instagram only: the post whose image the event shares. */
  shortcode?: string;
  /** Muse's image_url, when it sent a usable string. */
  imageUrl?: string;
  /** Set when image_url was present but unusable; the event is still kept. */
  imageProblem?: string;
}

function stringField(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return null;
  return trimmed;
}

/**
 * Validate one pushed event. Returns either a pipeline-ready observation or a
 * human-readable drop reason. The endpoint never invents facts: anything
 * ambiguous or malformed is dropped and reported, never defaulted into the
 * calendar. An unusable image_url never drops an event.
 *
 * The payload is documented in docs/agent-ingest.md.
 */
function validateEvent(
  raw: unknown,
  now: Date
): ValidEvent | { drop: string; title: string } {
  if (typeof raw !== "object" || raw === null) {
    return { drop: "event is not an object", title: "" };
  }
  const event = raw as Record<string, unknown>;
  const rawTitle = stringField(event.title, 200);
  const title = rawTitle ?? "";
  const drop = (reason: string) => ({ drop: reason, title });

  const source = parseAgentSource(event);
  if ("drop" in source) return drop(source.drop);
  if (!rawTitle) return drop("title is missing or empty");

  const date = parseSourceDateTime(event.date, TIMEZONE);
  if (Number.isNaN(date.getTime())) return drop("date is not a parseable date-time");
  if (date.getTime() < now.getTime() - MAX_PAST_DAYS * 86_400_000) {
    return drop("date is more than 14 days in the past");
  }
  if (date.getTime() > now.getTime() + MAX_FUTURE_DAYS * 86_400_000) {
    return drop("date is more than a year in the future");
  }

  let endDate: Date | null = null;
  if (event.endDate !== undefined && event.endDate !== null && event.endDate !== "") {
    endDate = parseSourceDateTime(event.endDate, TIMEZONE);
    if (Number.isNaN(endDate.getTime())) return drop("endDate is not a parseable date-time");
    if (endDate.getTime() < date.getTime()) return drop("endDate is before date");
    if (endDate.getTime() - date.getTime() > MAX_EVENT_HOURS * 3_600_000) {
      return drop("event is longer than 72 hours");
    }
  }

  const location = stringField(event.location, 200);
  if (!location) return drop("location is missing or empty");
  const town = stringField(event.town, 100);
  if (!town) return drop("town is missing or empty");

  let category = "Community";
  if (event.category !== undefined && event.category !== null && event.category !== "") {
    if (typeof event.category !== "string" || !(EVENT_CATEGORIES as readonly string[]).includes(event.category)) {
      return drop(`category "${String(event.category)}" is not a known category`);
    }
    category = event.category;
  }

  const description = typeof event.description === "string" ? event.description.trim().slice(0, 4000) : "";

  // Mirror the cron runner: location first, town as the fallback, drop only
  // when the place positively resolves outside the community radius.
  let verdict = checkLocation({ location });
  if (verdict.status === "unknown") verdict = checkLocation({ location: town });
  if (verdict.status === "too-far") {
    return drop(`out of area: ${verdict.place} is ${verdict.miles.toFixed(1)} mi away`);
  }

  let status: SourceObservation["status"] = "scheduled";
  if (source.kind === "web" && event.status !== undefined && event.status !== null && event.status !== "") {
    if (event.status !== "scheduled" && event.status !== "cancelled" && event.status !== "postponed") {
      return drop("status must be scheduled, cancelled, or postponed");
    }
    status = event.status;
  }

  const observation: SourceObservation = {
    title,
    description,
    date,
    endDate,
    location,
    town,
    category: category as SourceObservation["category"],
    status,
    availability: "unknown",
    sourceId: AGENT_PUSHES[source.kind].policy.id,
    sourceEventId: source.eventKey(title, date),
    sourceUrl: source.sourceUrl,
  };
  const { kind } = source;

  if (event.image_url === undefined || event.image_url === null || event.image_url === "") {
    return { kind, observation };
  }
  if (source.kind === "web") {
    return { kind, observation, imageProblem: "image_url is only supported for Instagram posts" };
  }
  const imageUrl = stringField(event.image_url, MAX_IMAGE_URL_LENGTH);
  return imageUrl
    ? { kind, observation, shortcode: source.shortcode, imageUrl }
    : { kind, observation, imageProblem: `image_url must be a link of at most ${MAX_IMAGE_URL_LENGTH} characters` };
}

/**
 * One stored image per post: a post that lists several events is fetched
 * once. Runs a few downloads at a time and stops starting new ones when the
 * budget runs out.
 */
async function storePostImages(
  posts: Map<string, string>,
  makeStore: () => ImageStore
): Promise<Map<string, StoredImageResult>> {
  const results = new Map<string, StoredImageResult>();
  if (posts.size === 0) return results;
  let store: ImageStore;
  try {
    store = makeStore();
  } catch (error) {
    const reason = error instanceof Error ? error.message : "image storage is not configured";
    for (const shortcode of posts.keys()) results.set(shortcode, { status: "failed", reason });
    return results;
  }
  const deadline = Date.now() + IMAGE_BUDGET_MS;
  const queue = [...posts];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [shortcode, imageUrl] = next;
      results.set(shortcode, Date.now() > deadline
        ? { status: "failed", reason: "skipped to stay within the request time; retried on the next push" }
        : await storeInstagramImage({ shortcode, imageUrl, store }));
    }
  };
  await Promise.all(Array.from({ length: IMAGE_CONCURRENCY }, worker));
  return results;
}

export async function POST(request: Request) {
  const auth = authorizeAgentIngest(request);
  if (auth === "not-configured") {
    return NextResponse.json(
      { ok: false, error: "agent ingest is not configured" },
      { status: 503 }
    );
  }
  if (auth === "unauthorized") {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "request body is not valid JSON" },
      { status: 400 }
    );
  }
  const events = (body as { events?: unknown })?.events;
  if (!Array.isArray(events)) {
    return NextResponse.json(
      { ok: false, error: 'request body must be { "events": [...] }' },
      { status: 400 }
    );
  }
  if (events.length > MAX_EVENTS_PER_REQUEST) {
    return NextResponse.json(
      { ok: false, error: `at most ${MAX_EVENTS_PER_REQUEST} events per request` },
      { status: 400 }
    );
  }

  const now = new Date();
  const valid: Array<ValidEvent & { index: number }> = [];
  const dropped: DroppedEvent[] = [];
  events.forEach((raw, index) => {
    const result = validateEvent(raw, now);
    if (!("observation" in result)) {
      dropped.push({ index, title: result.title, reason: result.drop });
      return;
    }
    const twin = result.kind === "web"
      && valid.find((event) => event.observation.sourceEventId === result.observation.sourceEventId);
    if (twin) {
      dropped.push({
        index,
        title: result.observation.title,
        reason: `same event as index ${twin.index}. If they are different showings, give each its own external_id`,
      });
      return;
    }
    valid.push({ ...result, index });
  });

  const posts = new Map<string, string>();
  for (const event of valid) {
    if (event.shortcode && event.imageUrl && !posts.has(event.shortcode)) posts.set(event.shortcode, event.imageUrl);
  }
  const images = await storePostImages(posts, createFirebaseImageStore);
  const imageFailures: ImageFailure[] = [];
  let imagesStored = 0;
  let imagesReused = 0;
  for (const result of images.values()) {
    if (result.status === "stored") imagesStored += 1;
    if (result.status === "reused") imagesReused += 1;
  }
  const accepted = valid.map((event) => {
    const image = event.shortcode ? images.get(event.shortcode) : undefined;
    const problem = event.imageProblem ?? (image?.status === "failed" ? image.reason : undefined);
    if (problem) imageFailures.push({ index: event.index, title: event.observation.title, reason: problem });
    return {
      ...event,
      observation: image && image.status !== "failed"
        ? { ...event.observation, imageUrl: image.url }
        : event.observation,
    };
  });

  const totals = { created: 0, updated: 0, verified: 0, candidates: 0, safetyHeld: false };
  const held: Array<{ index: number; title: string }> = [];
  for (const kind of ["instagram", "web"] as const) {
    const events = accepted.filter((event) => event.kind === kind);
    // An empty push still reconciles as Instagram, which reports whether published events were held.
    if (events.length === 0 && (kind === "web" || accepted.length > 0)) continue;
    const { policy, complete } = AGENT_PUSHES[kind];
    const result = await reconcileSource({
      db: getAdminDb(),
      source: policy,
      observations: events.map((event) => event.observation),
      checkedAt: now,
      from: new Date(now.getTime() - MAX_PAST_DAYS * 86_400_000),
      to: new Date(now.getTime() + MAX_FUTURE_DAYS * 86_400_000),
      complete,
      write: true,
    });
    totals.created += result.created;
    totals.updated += result.updated;
    totals.verified += result.verified;
    totals.candidates += result.candidates;
    totals.safetyHeld ||= result.safetyHeld;
    const listed = new Set(result.actions.flatMap((action) =>
      action.type === "create" || action.type === "update" || action.type === "verify"
        ? [action.observation.sourceEventId]
        : []));
    for (const { index, observation } of events) {
      if (!listed.has(observation.sourceEventId)) held.push({ index, title: observation.title });
    }
  }

  return NextResponse.json({
    ok: true,
    source: accepted.length > 0 && accepted.every((event) => event.kind === "web")
      ? AGENT_PUSHES.web.policy.id
      : AGENT_PUSHES.instagram.policy.id,
    received: events.length,
    accepted: accepted.length,
    dropped,
    ...totals,
    held,
    images: { stored: imagesStored, reused: imagesReused, failed: imageFailures },
  });
}
