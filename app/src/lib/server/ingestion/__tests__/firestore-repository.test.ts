import { describe, expect, it } from "vitest";
import type { Firestore } from "firebase-admin/firestore";

import { eventIdentityFingerprint } from "../identity";
import { reconcileSource } from "../firestore-repository";
import type { EventSourcePolicy, SourceObservation } from "../types";
import { FakeFirestore } from "./fake-firestore";

const checkedAt = new Date("2026-08-20T12:00:00.000Z");

function source(id: string): EventSourcePolicy {
  return {
    id, name: id, type: "ical", url: "https://example.com/feed.ics", town: "Westfield",
    timezone: "America/New_York", autoApprove: true, missingGraceRuns: 2,
    group: "core-libraries", allowedHosts: ["example.com"], expectedContentTypes: ["text/calendar"],
    timeoutMs: 1000, maxResponseBytes: 1000, freshnessThresholdHours: 24,
  };
}

function observation(overrides: Partial<SourceObservation> = {}): SourceObservation {
  return {
    title: "Story time", description: "Stories", date: new Date("2026-08-22T14:00:00.000Z"), endDate: null,
    location: "Memorial Library", town: "Westfield", category: "Family & Kids", status: "scheduled",
    availability: "unknown", sourceId: "source-a", sourceEventId: "123", sourceUrl: "https://example.com/123", ...overrides,
  };
}

async function reconcile(db: FakeFirestore, policy: EventSourcePolicy, event = observation()) {
  return reconcileSource({ db: db as unknown as Firestore, source: policy, observations: [event], checkedAt,
    from: new Date("2026-08-01"), to: new Date("2026-08-31"), complete: true, write: true });
}

describe("Firestore identity claims", () => {
  it("safety-holds the same virtual author talk syndicated by two libraries", async () => {
    const db = new FakeFirestore();
    const summit = observation({
      title: "Virtual Author Talk with David O. Stewart",
      location: "Summit Free Public Library",
      town: "Summit",
      sourceId: "summit-libcal",
    });
    const westfield = observation({
      title: summit.title,
      location: "Westfield Memorial Library",
      sourceId: "wml-libcal",
    });
    const fingerprint = eventIdentityFingerprint(summit);
    db.seed("events/summit-talk", { ...summit, identityFingerprint: fingerprint.hash });

    const result = await reconcile(db, source("wml-libcal"), westfield);

    expect(result).toMatchObject({ created: 0, candidates: 1, safetyHeld: true });
    expect(db.documentsIn("eventCandidates")[0]?.[1]).toMatchObject({
      reason: "possible-cross-source-duplicate",
      matchingEventIds: ["summit-talk"],
    });
  });

  it("holds a different-source fingerprint match as an admin candidate", async () => {
    const db = new FakeFirestore();
    const event = observation({ sourceId: "source-b" });
    const fingerprint = eventIdentityFingerprint(event);
    db.seed("events/event-a", { ...event, sourceId: "source-a", identityFingerprint: fingerprint.hash });

    const result = await reconcile(db, source("source-b"), event);

    expect(result).toMatchObject({ created: 0, candidates: 1, safetyHeld: true });
    expect(db.documentsIn("events")).toHaveLength(1);
    expect(db.documentsIn("eventCandidates")[0]?.[1]).toMatchObject({
      reason: "possible-cross-source-duplicate", matchingEventIds: ["event-a"], matchingSourceIds: ["source-a"],
    });
  });

  it("keeps same-source updates on the original event while moving its owned claim", async () => {
    const db = new FakeFirestore();
    const before = observation({ title: "Old title" });
    const after = observation({ title: "New title" });
    const oldIdentity = eventIdentityFingerprint(before);
    const newIdentity = eventIdentityFingerprint(after);
    db.seed("events/event-a", { ...before, identityFingerprint: oldIdentity.hash });
    db.seed(`eventFingerprintRegistry/${oldIdentity.hash}`, { eventId: "event-a", sourceId: "source-a" });

    const result = await reconcile(db, source("source-a"), after);

    expect(result).toMatchObject({ updated: 1, candidates: 0 });
    expect(db.read("events/event-a")).toMatchObject({ title: "New title", identityFingerprint: newIdentity.hash });
    expect(db.read(`eventFingerprintRegistry/${oldIdentity.hash}`)).toBeUndefined();
    expect(db.read(`eventFingerprintRegistry/${newIdentity.hash}`)).toMatchObject({ eventId: "event-a" });
  });

  it("holds an update when its new fingerprint is claimed by another event", async () => {
    const db = new FakeFirestore();
    const before = observation({ title: "Old title" });
    const after = observation({ title: "New title" });
    const oldIdentity = eventIdentityFingerprint(before);
    const newIdentity = eventIdentityFingerprint(after);
    db.seed("events/event-a", { ...before, identityFingerprint: oldIdentity.hash });
    db.seed("events/event-b", { ...after, sourceId: "source-b", identityFingerprint: newIdentity.hash });
    db.seed(`eventFingerprintRegistry/${oldIdentity.hash}`, { eventId: "event-a", sourceId: "source-a" });
    db.seed(`eventFingerprintRegistry/${newIdentity.hash}`, { eventId: "event-b", sourceId: "source-b" });

    const result = await reconcile(db, source("source-a"), after);

    expect(result).toMatchObject({ updated: 0, candidates: 1, safetyHeld: true });
    expect(db.read("events/event-a")).toMatchObject({ title: "Old title", identityFingerprint: oldIdentity.hash });
    expect(db.read(`eventFingerprintRegistry/${oldIdentity.hash}`)).toBeDefined();
  });

  it("does not count a held verify as successfully verified", async () => {
    const db = new FakeFirestore();
    const event = observation();
    const identity = eventIdentityFingerprint(event);
    db.seed("events/event-a", { ...event, identityFingerprint: identity.hash });
    db.seed("events/event-b", { ...event, sourceId: "source-b", identityFingerprint: identity.hash });
    db.seed(`eventFingerprintRegistry/${identity.hash}`, { eventId: "event-b", sourceId: "source-b" });

    const result = await reconcile(db, source("source-a"), event);

    expect(result).toMatchObject({ verified: 0, candidates: 1, safetyHeld: true, actions: [] });
  });

  it("claims a pre-registry same-source update", async () => {
    const db = new FakeFirestore();
    const before = observation({ title: "Old title" });
    const after = observation({ title: "New title" });
    const identity = eventIdentityFingerprint(after);
    db.seed("events/event-a", before);

    await reconcile(db, source("source-a"), after);

    expect(db.read(`eventFingerprintRegistry/${identity.hash}`)).toMatchObject({ eventId: "event-a" });
  });

  it("allows only one of two concurrent cross-source creates to publish", async () => {
    const db = new FakeFirestore();
    const eventA = observation({ sourceId: "source-a" });
    const eventB = observation({ sourceId: "source-b", sourceEventId: "other" });
    const [first, second] = await Promise.all([
      reconcile(db, source("source-a"), eventA),
      reconcile(db, source("source-b"), eventB),
    ]);

    expect(first.created + second.created).toBe(1);
    expect(first.candidates + second.candidates).toBe(1);
    expect(db.documentsIn("events")).toHaveLength(1);
    expect(db.documentsIn("eventCandidates")).toHaveLength(1);
  });

  it("holds a registry that points to a missing event", async () => {
    const db = new FakeFirestore();
    const event = observation();
    const identity = eventIdentityFingerprint(event);
    db.seed(`eventFingerprintRegistry/${identity.hash}`, { eventId: "missing", sourceId: "source-z" });

    const result = await reconcile(db, source("source-a"), event);

    expect(result).toMatchObject({ created: 0, candidates: 1, safetyHeld: true });
    expect(db.documentsIn("eventCandidates")[0]?.[1]).toMatchObject({ reason: "fingerprint-registry-inconsistency" });
  });
});

describe("the same event from another source", () => {
  const show = observation({
    title: "The Nutcracker", date: new Date("2026-08-22T23:00:00.000Z"), location: "Hamilton Stage", town: "Rahway",
    sourceId: "ucpac", sourceEventId: "9", sourceUrl: "https://ucpac.org/event/nutcracker/",
  });
  const found = (overrides: Partial<SourceObservation> = {}) => observation({
    ...show, location: "Hamilton Stage, 360 Hamilton St., Rahway, NJ", town: "Westfield",
    date: new Date("2026-08-22T23:30:00.000Z"),
    sourceId: "search", sourceEventId: "https://patch.example/n", sourceUrl: "https://patch.example/n", ...overrides,
  });
  const search: EventSourcePolicy = { ...source("search"), type: "llm-search" };
  const seeded = (extra: object = {}) => {
    const db = new FakeFirestore();
    db.seed("events/listed", { ...show, publicationStatus: "published", freshnessStatus: "current", lastVerifiedAt: checkedAt, ...extra });
    return db;
  };

  it.each([
    ["title, day, and a venue inside the other's address", found()],
    ["title, day, and town", found({ title: "The Nutcracker!", location: "UCPAC", town: "Rahway" })],
    ["event page and day", found({ title: "Nutcracker 2026", location: "Main St", sourceUrl: "http://www.ucpac.org/event/nutcracker?utm_source=p" })],
  ])("is held on matching %s", async (_rule, event) => {
    const db = seeded();
    expect(await reconcile(db, search, event)).toMatchObject({ created: 0, candidates: 1 });
    expect(db.documentsIn("events")).toHaveLength(1);
    expect(db.documentsIn("eventCandidates")[0][1]).toMatchObject({
      reason: "possible-cross-source-duplicate", matchingEventIds: ["listed"], matchingSourceIds: ["ucpac"],
    });
  });

  it.each([
    ["another day", found({ date: new Date("2026-08-23T23:00:00.000Z") })],
    ["another place", found({ location: "Westfield High School", town: "Westfield" })],
    ["another title at the same venue", found({ title: "Swan Lake" })],
    ["another title from a shared calendar page", found({ title: "Swan Lake", sourceUrl: "https://ucpac.org/events/" })],
  ])("is published when it is on %s", async (_difference, event) => {
    const db = seeded({ sourceUrl: "https://ucpac.org/events/" });
    expect(await reconcile(db, search, event)).toMatchObject({ created: 1, candidates: 0 });
  });

  it("never takes the listed event off the site, however often it is reported", async () => {
    const db = seeded();
    const identical = { ...found(), ...show, sourceId: "search", sourceEventId: "x" };
    db.seed("events/listed", { ...db.read("events/listed"), identityFingerprint: eventIdentityFingerprint(show).hash });
    for (let run = 0; run < 3; run += 1) {
      await reconcile(db, search, found());
      await reconcile(db, search, identical);
    }
    expect(db.read("events/listed")).toMatchObject({ publicationStatus: "published", freshnessStatus: "current" });
  });

  it("does not take another event off the site when an update collides with it", async () => {
    const db = new FakeFirestore();
    const mine = observation({ title: "Old title" });
    const theirs = observation({ title: "New title", sourceId: "source-b" });
    const claimed = eventIdentityFingerprint(theirs).hash;
    db.seed("events/mine", { ...mine, publicationStatus: "published" });
    db.seed("events/theirs", { ...theirs, publicationStatus: "published", identityFingerprint: claimed });
    db.seed(`eventFingerprintRegistry/${claimed}`, { eventId: "theirs", sourceId: "source-b" });
    for (let run = 0; run < 3; run += 1) await reconcile(db, source("source-a"), observation({ title: "New title" }));
    expect(db.read("events/theirs")).toMatchObject({ publicationStatus: "published" });
  });

  it("replaces a listing its own source stopped confirming, and ignores hidden ones", async () => {
    for (const hidden of [
      { freshnessStatus: "stale" },
      { lastVerifiedAt: new Date(checkedAt.getTime() - 48 * 3_600_000) },
      { publicationStatus: "suppressed" },
    ]) expect(await reconcile(seeded(hidden), search, found()), JSON.stringify(hidden)).toMatchObject({ created: 1 });
  });

  it("keeps two showings from one structured feed", async () => {
    const db = seeded();
    const evening = observation({ ...show, sourceEventId: "10", date: new Date("2026-08-23T02:00:00.000Z") });
    const result = await reconcileSource({ db: db as unknown as Firestore, source: source("ucpac"), observations: [show, evening],
      checkedAt, from: new Date("2026-08-01"), to: new Date("2026-08-31"), complete: true, write: true });
    expect(result).toMatchObject({ created: 1, verified: 1, candidates: 0 });
  });

  it("refreshes a model's own event when it cites a new page the next day", async () => {
    const db = new FakeFirestore();
    await reconcile(db, search, found());
    const result = await reconcile(db, search, found({ sourceEventId: "https://b.example/n", sourceUrl: "https://b.example/n" }));
    expect(result).toMatchObject({ created: 0, updated: 1, missing: 0, candidates: 0 });
    expect(db.documentsIn("events")).toHaveLength(1);
    expect(db.documentsIn("events")[0][1]).toMatchObject({ sourceEventId: "https://patch.example/n", sourceUrl: "https://b.example/n" });
  });

  it("predicts the hold in a dry run without writing", async () => {
    const db = seeded();
    const result = await reconcileSource({ db: db as unknown as Firestore, source: search, observations: [found()], checkedAt,
      from: new Date("2026-08-01"), to: new Date("2026-08-31"), complete: true, write: false });
    expect(result).toMatchObject({ created: 0, candidates: 1 });
    expect(db.documentsIn("eventCandidates")).toHaveLength(0);
  });
});

describe("counts when the deadline cuts a run short", () => {
  const events = (count: number) => Array.from({ length: count }, (_, index) =>
    observation({ title: `Program ${index}`, sourceEventId: String(index) }));
  const run = (db: FakeFirestore, observations: SourceObservation[], deadlineAt: Date) => reconcileSource({
    db: db as unknown as Firestore, source: source("source-a"), observations, checkedAt,
    from: new Date("2026-08-01"), to: new Date("2026-08-31"), complete: true, write: true, deadlineAt,
  });

  it("reports nothing created when the deadline passed before the first write", async () => {
    const db = new FakeFirestore();
    const result = await run(db, events(30), new Date(Date.now() - 1));
    expect(result).toMatchObject({ created: 0, updated: 0, verified: 0, missing: 0, stale: 0, incomplete: true, actions: [] });
    expect(db.documentsIn("events")).toHaveLength(0);
  });

  it("reports exactly the events saved before the deadline", async () => {
    const db = new FakeFirestore();
    const transact = db.runTransaction.bind(db);
    db.runTransaction = (async (fn) => {
      await new Promise((resolve) => setTimeout(resolve, 15));
      return transact(fn);
    }) as typeof db.runTransaction;
    const result = await run(db, events(30), new Date(Date.now() + 100));
    expect(result.created).toBeGreaterThan(0);
    expect(result.created).toBeLessThan(30);
    expect(result.created).toBe(db.documentsIn("events").length);
    expect(result.actions).toHaveLength(result.created);
    expect(result).toMatchObject({ incomplete: true, safetyHeld: true });
  });

  it("confirms listed events before adding new ones", async () => {
    const db = new FakeFirestore();
    const listed = events(12);
    listed.forEach((event, index) => db.seed(`events/e${index}`, { ...event, publicationStatus: "published" }));
    const added = observation({ title: "New", sourceEventId: "new" });
    const order: string[] = [];
    const write = db.write.bind(db);
    db.write = (path, value, merge) => {
      if (path.startsWith("events/")) order.push(String(value.title));
      write(path, value, merge);
    };
    const result = await run(db, [added, ...listed], new Date(Date.now() + 60_000));
    expect(result).toMatchObject({ created: 1, verified: 12 });
    expect(order.at(-1)).toBe("New");
  });
});
