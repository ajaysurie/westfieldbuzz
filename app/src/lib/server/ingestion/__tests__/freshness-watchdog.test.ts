import { afterEach, expect, it, vi } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import { createFirestoreEventRepository } from "@/lib/server/event-query/firestore-event-repository";
import { runFreshnessWatchdog } from "../freshness-watchdog";

const store = vi.hoisted(() => ({ docs: [] as Array<{ id: string; data: () => Record<string, unknown>; ref: { set: (value: object) => Promise<void> } }> }));
function db() {
  const query = { where: () => query, orderBy: () => query, limit: () => query, get: async () => ({ docs: store.docs }) };
  return { collection: (name: string) => name === "events" ? query : { get: async () => ({ docs: [] }) } };
}
vi.mock("firebase-admin/app", () => ({ getApps: () => [], initializeApp: () => ({}), cert: () => ({}), applicationDefault: () => ({}) }));
vi.mock("firebase-admin/firestore", async (original) => ({ ...await original<object>(), getFirestore: () => db() }));

const NOW = new Date("2026-12-18T17:00:00Z");

function seed(...sources: string[]) {
  store.docs = sources.map((sourceId) => {
    const value: Record<string, unknown> = {
      title: sourceId, sourceId, date: new Date("2027-01-15T00:00:00Z"), freshnessStatus: "current",
      publicationStatus: "published", lastVerifiedAt: new Date("2026-12-01T00:00:00Z"),
    };
    return { id: sourceId, data: () => value, ref: { set: async (next: object) => { Object.assign(value, next); } } };
  });
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

it("expires only events that something re-reads, and the server lists the rest", async () => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.stubEnv("FIREBASE_PROJECT_ID", "p"); vi.stubEnv("FIREBASE_CLIENT_EMAIL", "e"); vi.stubEnv("FIREBASE_PRIVATE_KEY", "k");
  seed("manual-admin", "muse-agent-web", "muse-agent-instagram", "wml-libcal");

  expect(await runFreshnessWatchdog({ db: db() as unknown as Firestore, now: NOW })).toMatchObject({ status: "success", staleEvents: 2 });
  expect(store.docs.map((doc) => doc.data().freshnessStatus)).toEqual(["current", "current", "stale", "stale"]);

  store.docs[0].data().freshnessStatus = "stale"; // Left by the watchdog before it skipped these.
  const events = await createFirestoreEventRepository().listPublishedEvents({ from: NOW, to: NOW, limit: 10 });
  expect(events.map(({ id, freshnessStatus }) => [id, freshnessStatus])).toEqual([["manual-admin", "current"], ["muse-agent-web", "current"]]);
});
