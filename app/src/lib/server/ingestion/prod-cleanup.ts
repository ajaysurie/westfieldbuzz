import { FieldValue, Timestamp, type DocumentData, type Firestore } from "firebase-admin/firestore";
import { easternMidnight } from "../../events/eastern-day";
import { isRecheckedSource, isWithinVerificationAge, MANUAL_SOURCE_ID } from "../../events/freshness";
import { icalEventUrl, stableContentEventId } from "./adapters";
import { isModelBacked, isSameListing } from "./duplicate-match";
import { sourceRecordId } from "./firestore-repository";
import { slotRuns } from "./library-filters";
import { citesThisSite } from "./llm-extractor";
import { sourceById } from "./source-registry";

/**
 * One-time repair of records written before the December 2026 ingestion fixes.
 *
 * Planning only reads. `applyCleanup` performs the plan, and every step can be
 * run again safely after an interruption.
 */

const SCHOOLS_SOURCE_ID = "westfield-schools-ical";

/** Sources replaced by a structured feed. Their records would block the new feed's. */
const RETIRED_SOURCE_IDS = ["fanwood-library-llm", "vacnj-llm"];

const RANDOM_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?::|$)/i;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface CleanupEvent {
  id: string;
  title: string;
  description: string;
  date: Date;
  endDate: Date | null;
  location: string;
  town: string;
  sourceId: string;
  sourceEventId: string;
  sourceUrl: string;
  publicationStatus: string;
  freshnessStatus: string;
  lastVerifiedAt: Date | null;
  identityFingerprint?: string;
  interestedCount: number;
}

export interface CleanupPlan {
  urlFixes: Array<{ eventId: string; title: string; from: string; to: string }>;
  duplicates: Array<{
    eventId: string;
    title: string;
    sourceId: string;
    reason: "same-listing" | "cites-this-site" | "appointment-slot";
    keptEventId: string | null;
    keptSourceId: string | null;
    identityFingerprint?: string;
    keptFingerprint?: string;
  }>;
  /** Events that absorb the end time of the slots after them. */
  extensions: Array<{ eventId: string; title: string; endDate: Date }>;
  deletions: Array<{ eventId: string; title: string; sourceId: string; identityFingerprint?: string }>;
  /** School events someone saved, or an operator suppressed, keep their record and take the new stable ID. */
  rekeys: Array<{ eventId: string; title: string; from: string; to: string }>;
  /** Saved events from a retired source, which an operator must decide on. */
  keptForSaves: Array<{ eventId: string; title: string; sourceId: string }>;
  staleCandidateIds: string[];
}

/** Higher wins. An operator's own entry is never suppressed for a crawler's. */
function authority(sourceId: string): number {
  if (sourceId === MANUAL_SOURCE_ID) return 4;
  const type = sourceById(sourceId)?.type;
  if (type === "llm-search" || (!type && /llm-search$/.test(sourceId))) return 1;
  if ((type && isModelBacked({ type })) || (!type && /-llm$|^muse-agent/.test(sourceId))) return 2;
  return 3;
}

function isFromModel(sourceId: string): boolean {
  return authority(sourceId) <= 2;
}

function isListed(event: CleanupEvent, now: Date): boolean {
  if (event.publicationStatus !== "published") return false;
  if (!isRecheckedSource(event.sourceId)) return true;
  return event.freshnessStatus !== "stale" && isWithinVerificationAge(event, now);
}

/** The ID the next crawl will compute for a stored school event. */
function stableSchoolEventId(event: CleanupEvent): string {
  // All-day events were stored at midnight UTC. The adapter now reads them as
  // midnight Eastern on the same calendar date.
  const length = event.endDate ? event.endDate.getTime() - event.date.getTime() : 0;
  const allDay = length > 0 && length % DAY_MS === 0 && event.date.getTime() % DAY_MS === 0;
  const start = allDay ? easternMidnight(new Date(event.date.getTime() + DAY_MS / 2)) : event.date;
  return stableContentEventId({ start, title: event.title, location: event.location });
}

function needsUrlFix(sourceUrl: string): boolean {
  return sourceUrl.startsWith("/") || /\/iCalendar\.aspx/i.test(sourceUrl);
}

export function planCleanup(input: {
  events: CleanupEvent[];
  candidates: Array<{ id: string; sourceId?: string; reason?: string; reviewStatus?: string }>;
  savedEventIds: Set<string>;
  now: Date;
}): CleanupPlan {
  const { events, savedEventIds, now } = input;
  const plan: CleanupPlan = {
    urlFixes: [], duplicates: [], extensions: [], deletions: [], rekeys: [], keptForSaves: [],
    staleCandidateIds: input.candidates
      // A candidate an operator already decided on is a record of that decision.
      .filter((candidate) => candidate.sourceId === SCHOOLS_SOURCE_ID
        && candidate.reason === "existing-event-conflict"
        && (candidate.reviewStatus ?? "pending") === "pending")
      .map((candidate) => candidate.id),
  };
  const isSaved = (event: CleanupEvent) => savedEventIds.has(event.id) || event.interestedCount > 0;

  const removed = new Set<string>();
  const stableIds = new Set(events
    .filter((event) => event.sourceId === SCHOOLS_SOURCE_ID)
    .map((event) => event.sourceEventId));
  for (const event of events) {
    const staleSchoolId = event.sourceId === SCHOOLS_SOURCE_ID && RANDOM_UUID.test(event.sourceEventId);
    if (!staleSchoolId && !RETIRED_SOURCE_IDS.includes(event.sourceId)) continue;
    // Deleting a suppressed event would let the next crawl publish it again.
    const suppressed = event.publicationStatus === "suppressed";
    if (staleSchoolId && (isSaved(event) || suppressed)) {
      const to = stableSchoolEventId(event);
      if (!stableIds.has(to)) {
        stableIds.add(to);
        plan.rekeys.push({ eventId: event.id, title: event.title, from: event.sourceEventId, to });
        continue;
      }
    }
    if (suppressed) continue;
    if (isSaved(event)) {
      plan.keptForSaves.push({ eventId: event.id, title: event.title, sourceId: event.sourceId });
      continue;
    }
    removed.add(event.id);
    plan.deletions.push({
      eventId: event.id,
      title: event.title,
      sourceId: event.sourceId,
      identityFingerprint: event.identityFingerprint,
    });
  }

  const published = events
    .filter((event) => event.publicationStatus === "published" && !removed.has(event.id));
  // Later steps compare the repaired links, not the broken ones.
  const repaired = published.map((event) => {
    const source = sourceById(event.sourceId);
    if (!source || !needsUrlFix(event.sourceUrl)) return event;
    const to = icalEventUrl(source, event.sourceUrl, event.description);
    if (to === event.sourceUrl) return event;
    plan.urlFixes.push({ eventId: event.id, title: event.title, from: event.sourceUrl, to });
    return { ...event, sourceUrl: to };
  });

  const suppress = (
    event: CleanupEvent,
    reason: CleanupPlan["duplicates"][number]["reason"],
    kept: CleanupEvent | null
  ) => plan.duplicates.push({
    eventId: event.id,
    title: event.title,
    sourceId: event.sourceId,
    reason,
    keptEventId: kept?.id ?? null,
    keptSourceId: kept?.sourceId ?? null,
    identityFingerprint: event.identityFingerprint,
    keptFingerprint: kept?.identityFingerprint,
  });

  const today = easternMidnight(now);
  // A listing the site already hides must not displace one it shows.
  const upcoming = repaired.filter((event) => event.date >= today && isListed(event, now));
  const remaining: CleanupEvent[] = [];
  for (const event of upcoming) {
    if (isFromModel(event.sourceId) && citesThisSite(event.sourceUrl)) {
      suppress(event, "cites-this-site", null);
    } else {
      remaining.push(event);
    }
  }

  for (const [first, ...rest] of librarySlots(remaining)) {
    plan.extensions.push({ eventId: first.id, title: first.title, endDate: rest.at(-1)!.endDate! });
    for (const slot of rest) {
      suppress(slot, "appointment-slot", first);
      remaining.splice(remaining.indexOf(slot), 1);
    }
  }

  const kept: CleanupEvent[] = [];
  const byAuthority = [...remaining].sort((a, b) =>
    authority(b.sourceId) - authority(a.sourceId)
    || Number(isSaved(b)) - Number(isSaved(a))
    || a.id.localeCompare(b.id));
  for (const event of byAuthority) {
    const original = kept.find((other) =>
      // Two records of one structured feed are two showings, not a duplicate.
      (other.sourceId !== event.sourceId || isFromModel(event.sourceId))
      && isSameListing(event, other));
    if (original) suppress(event, "same-listing", original);
    else kept.push(event);
  }
  return plan;
}

/** Runs of sign-up slots, found with the rule the library adapters use. */
function librarySlots(events: CleanupEvent[]): CleanupEvent[][] {
  const bySource = new Map<string, CleanupEvent[]>();
  for (const event of events) {
    if (sourceById(event.sourceId)?.group !== "core-libraries") continue;
    bySource.set(event.sourceId, [...(bySource.get(event.sourceId) ?? []), event]);
  }
  return [...bySource.values()].flatMap(slotRuns).filter((run) => run.length > 1);
}

function dateOf(value: unknown): Date | null {
  if (value instanceof Date) return value;
  return value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function"
    ? value.toDate()
    : null;
}

function cleanupEvent(id: string, data: DocumentData): CleanupEvent | null {
  const date = dateOf(data.date);
  if (!date) return null;
  const string = (value: unknown) => typeof value === "string" ? value : "";
  return {
    id,
    title: string(data.title),
    description: string(data.description),
    date,
    endDate: dateOf(data.endDate),
    location: string(data.location),
    town: string(data.town),
    sourceId: string(data.sourceId),
    sourceEventId: string(data.sourceEventId),
    sourceUrl: string(data.sourceUrl),
    publicationStatus: string(data.publicationStatus),
    freshnessStatus: string(data.freshnessStatus),
    lastVerifiedAt: dateOf(data.lastVerifiedAt),
    identityFingerprint: string(data.identityFingerprint) || undefined,
    interestedCount: typeof data.interestedCount === "number" ? data.interestedCount : 0,
  };
}

export async function loadCleanupPlan(db: Firestore, now = new Date()): Promise<CleanupPlan> {
  const [events, candidates, saves] = await Promise.all([
    db.collection("events").get(),
    db.collection("eventCandidates").where("sourceId", "==", SCHOOLS_SOURCE_ID).get(),
    db.collectionGroup("savedEvents").get(),
  ]);
  return planCleanup({
    events: events.docs.flatMap((document) => cleanupEvent(document.id, document.data()) ?? []),
    candidates: candidates.docs.map((document) => {
      const { sourceId, reason, reviewStatus } = document.data();
      return { id: document.id, sourceId, reason, reviewStatus };
    }),
    savedEventIds: new Set(saves.docs.map((document) => document.data().eventId ?? document.id)),
    now,
  });
}

const WRITE_CONCURRENCY = 20;

async function forEachLimited<T>(items: T[], run: (item: T) => Promise<unknown>): Promise<void> {
  for (let offset = 0; offset < items.length; offset += WRITE_CONCURRENCY) {
    await Promise.all(items.slice(offset, offset + WRITE_CONCURRENCY).map(run));
  }
}

export async function applyCleanup(db: Firestore, plan: CleanupPlan): Promise<void> {
  const events = db.collection("events");
  const registry = db.collection("eventFingerprintRegistry");
  const updatedAt = () => FieldValue.serverTimestamp();

  await forEachLimited(plan.urlFixes, (fix) =>
    events.doc(fix.eventId).set({ sourceUrl: fix.to, updatedAt: updatedAt() }, { merge: true }));

  await forEachLimited(plan.extensions, (extension) =>
    events.doc(extension.eventId).set({
      endDate: Timestamp.fromDate(extension.endDate),
      updatedAt: updatedAt(),
    }, { merge: true }));

  // Suppressed rather than deleted: the source may report the event again, and
  // a suppressed record stays suppressed where a deleted one would come back.
  await forEachLimited(plan.duplicates, (duplicate) => db.runTransaction(async (transaction) => {
    const eventRef = events.doc(duplicate.eventId);
    const claimRef = duplicate.identityFingerprint ? registry.doc(duplicate.identityFingerprint) : null;
    const claim = claimRef ? await transaction.get(claimRef) : null;
    if (claimRef && claim?.exists && claim.data()?.eventId === duplicate.eventId) {
      if (duplicate.keptEventId && duplicate.keptFingerprint === duplicate.identityFingerprint) {
        transaction.set(claimRef, {
          eventId: duplicate.keptEventId,
          sourceId: duplicate.keptSourceId,
          updatedAt: updatedAt(),
        }, { merge: true });
      } else {
        transaction.delete(claimRef);
      }
    }
    transaction.set(eventRef, {
      publicationStatus: "suppressed",
      suppressedAt: updatedAt(),
      suppressedBy: "cleanup-prod-data",
      suppressionReason: duplicate.keptEventId
        ? `${duplicate.reason}: ${duplicate.keptEventId}`
        : duplicate.reason,
      updatedAt: updatedAt(),
    }, { merge: true });
  }));

  await forEachLimited(plan.rekeys, async (rekey) => {
    await events.doc(rekey.eventId).set({ sourceEventId: rekey.to, updatedAt: updatedAt() }, { merge: true });
    await db.recursiveDelete(
      db.collection("eventSources").doc(sourceRecordId(SCHOOLS_SOURCE_ID, rekey.from)));
  });

  await forEachLimited(plan.deletions, async (deletion) => {
    const sources = await db.collection("eventSources").where("eventId", "==", deletion.eventId).get();
    // The event goes last, so an interrupted run finds it again and finishes.
    await Promise.all(sources.docs.map((document) => db.recursiveDelete(document.ref)));
    if (deletion.identityFingerprint) {
      const claimRef = registry.doc(deletion.identityFingerprint);
      const claim = await claimRef.get();
      if (claim.exists && claim.data()?.eventId === deletion.eventId) await claimRef.delete();
    }
    await events.doc(deletion.eventId).delete();
  });

  await forEachLimited(plan.staleCandidateIds, (id) => db.collection("eventCandidates").doc(id).delete());
}
