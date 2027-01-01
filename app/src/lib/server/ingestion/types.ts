import type { EventDocument, EventFacts } from "../../events/types";

export interface EventSourcePolicy {
  id: string;
  name: string;
  type:
    | "libcal"
    | "mylibrary-rss"
    | "ical"
    | "civicplus-ical"
    | "jsonld"
    | "jsonld-index"
    | "eventbrite-organizer"
    | "llm-extract"
    | "llm-search"
    | "instagram-profile"
    | "agent-push"
    | "squarespace-json"
    | "wordpress-mec-html"
    | "wordpress-tribe-json"
    | "patch-calendar"
    | "jevents-list"
    | "events-booking-month"
    | "runsignup-json";
  url: string;
  /** patch-calendar: one page per community, all read into one source because
   * neighboring Patch sites share the same posts. */
  pageUrls?: string[];
  publicUrl?: string;
  calendarId?: string;
  calendarIds?: number[];
  town: string;
  timezone: string;
  autoApprove: boolean;
  missingGraceRuns: number;
  group:
    | "core-libraries"
    | "core-town-school"
    | "nearby-venues"
    | "venue-search";
  allowedHosts: string[];
  expectedContentTypes: string[];
  timeoutMs: number;
  maxResponseBytes: number;
  expectedLayoutMarker?: string;
  /** jsonld-index: regex matched against link pathnames on the index page; each
   * matching page is fetched for JSON-LD events. */
  detailLinkPattern?: string;
  /** jsonld-index: upper bound on detail pages fetched per run. */
  maxDetailPages?: number;
  /** llm-search: replaces the default town-wide search angles with these
   * queries — use for a single venue that web search covers better than its
   * own site does (protected calendars, client-rendered ticketing). */
  searchQueries?: string[];
  /** llm-search: the venue sells every night of a run from one page, so the date
   * is part of each event's identity. */
  datedEventIds?: boolean;
  /** instagram-profile: upper bound on recent posts read per run. */
  maxPosts?: number;
  minimumExpectedEvents?: number;
  anomalyFloorRatio?: number;
  freshnessThresholdHours: number;
  junkTitlePatterns?: string[];
  /** The venue's name and address. llm-extract uses it when a single-venue page
   * names no place, where the event would otherwise be dropped; ical uses it
   * when the feed gives only the venue's street address. */
  defaultLocation?: string;
  /** iCal: the feed issues a new random UID for every event on every request,
   * so events are keyed by start, title, and place instead. */
  useStableContentId?: boolean;
}

export type SourceObservation = EventFacts<Date> & {
  /** Previous stable source keys that identify this same upstream occurrence. */
  sourceEventAliases?: string[];
};

export interface ExistingSourceEvent extends EventDocument<Date> {
  id: string;
  identityFingerprint?: string;
}

export type CreateReconciliationAction = {
  type: "create";
  eventId: null;
  observation: SourceObservation;
  event: EventDocument<Date>;
  changedFields: string[];
};

export type ExistingObservedReconciliationAction = {
  type: "update" | "verify";
  eventId: string;
  observation: SourceObservation;
  event: EventDocument<Date>;
  changedFields: string[];
  previousIdentityFingerprint?: string;
};

export type ObservedReconciliationAction =
  | CreateReconciliationAction
  | ExistingObservedReconciliationAction;

export type ReconciliationAction =
  | ObservedReconciliationAction
  | {
      type: "missing" | "stale";
      eventId: string;
      event: EventDocument<Date>;
      changedFields: string[];
    }
  | {
      type: "safety-held";
      observation: SourceObservation;
      reason:
        | "ambiguous-source-event-alias"
        | "possible-cross-source-duplicate"
        | "fingerprint-registry-inconsistency"
        | "existing-event-conflict";
      matchingEventIds: string[];
      matchingSourceIds?: string[];
    };

export interface ReconciliationPlan {
  actions: ReconciliationAction[];
  created: number;
  updated: number;
  verified: number;
  missing: number;
  stale: number;
  safetyHeld: number;
}

export interface SourceFetchResult {
  events: SourceObservation[];
  complete: boolean;
  errors: string[];
  warnings: string[];
  responseBytes: number;
  fetchedUrl: string;
}

export interface SourceRunResult {
  sourceId: string;
  sourceName: string;
  status: "success" | "partial" | "failed";
  fetched: number;
  created: number;
  updated: number;
  verified: number;
  missing: number;
  stale: number;
  candidates: number;
  safetyHeld: boolean;
  errors: string[];
  warnings: string[];
  durationMs: number;
  /** The runner stopped before all planned writes could safely start. */
  incomplete?: boolean;
}
