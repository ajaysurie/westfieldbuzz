import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/lib/server/ingestion/__tests__/fake-firestore";

const store = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/lib/server/firebase-admin", () => ({ getAdminDb: () => store.db, getAdminBucket: vi.fn() }));

import { POST } from "./route";

const NOW = new Date("2026-12-18T17:00:00Z");
const CAROLERS = {
  source_name: "Mayor Berman's Westfield Weekly",
  title: "Holiday Carolers and Jazz Trio",
  date: "2026-12-19T12:00",
  endDate: "2026-12-19T15:00",
  location: "Elm & East Broad Streets",
  town: "Westfield",
  category: "Music",
};
const INSTAGRAM = {
  instagram_handle: "stagehousetavern",
  post_url: "https://www.instagram.com/p/ABC123xyz/",
  title: "Live Jazz Friday",
  date: "2026-12-25T19:00",
  location: "Stage House Tavern",
  town: "Scotch Plains",
};

let db: FakeFirestore;

async function push(...events: unknown[]) {
  const response = await POST(new Request("https://westfieldbuzz.com/api/ingest/agent-events", {
    method: "POST",
    headers: { authorization: "Bearer test-key" },
    body: JSON.stringify({ events }),
  }));
  return response.json();
}

const listed = () => db.documentsIn("events").map(([, event]) => event);
const dropReason = async (event: Record<string, unknown>) => (await push(event)).dropped[0]?.reason;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  process.env.AGENT_INGEST_KEY = "test-key";
  db = new FakeFirestore();
  store.db = db;
});

describe("events from email and the web", () => {
  it("publishes an event that has a source name and no link, in Eastern time", async () => {
    expect(await push(CAROLERS)).toMatchObject({
      source: "muse-agent-web", accepted: 1, created: 1, dropped: [], held: [],
    });
    const [event] = listed();
    expect(event).toMatchObject({
      title: "Holiday Carolers and Jazz Trio", category: "Music", town: "Westfield", sourceUrl: "",
      publicationStatus: "published", freshnessStatus: "current",
    });
    expect((event.date as { toDate(): Date }).toDate().toISOString()).toBe("2026-12-19T17:00:00.000Z");
  });

  it("updates the same event when it is pushed again with a new time, link, or title casing", async () => {
    await push(CAROLERS);
    const again = await push({
      ...CAROLERS, source_name: "Mayor Berman’s  Westfield Weekly", title: "HOLIDAY CAROLERS and Jazz Trio",
      date: "2026-12-19T13:00", source_url: "https://www.westfieldnj.gov/weekly",
    });
    expect(again).toMatchObject({ created: 0, updated: 1, held: [] });
    expect(listed()).toHaveLength(1);
    expect(listed()[0].sourceUrl).toBe("https://www.westfieldnj.gov/weekly");
  });

  it("follows an external_id through a new title and day", async () => {
    await push({ ...CAROLERS, external_id: "carolers-2026" });
    expect(await push({ ...CAROLERS, external_id: "carolers-2026", title: "Carolers (rain date)", date: "2026-12-20T12:00", endDate: "2026-12-20T15:00" }))
      .toMatchObject({ created: 0, updated: 1 });
    expect(listed().map(({ title }) => title)).toEqual(["Carolers (rain date)"]);
  });

  it("marks an event cancelled, and rejects a status it does not know", async () => {
    await push(CAROLERS);
    expect(await push({ ...CAROLERS, status: "cancelled" })).toMatchObject({ created: 0, updated: 1 });
    expect(listed().map(({ status }) => status)).toEqual(["cancelled"]);
    expect(await dropReason({ ...CAROLERS, status: "maybe" })).toContain("status must be");
  });

  it("keeps the same title and day from two sources apart, by source_id, name, or link", async () => {
    const result = await push(
      { ...CAROLERS, source_id: "a", location: "Elm Street" },
      { ...CAROLERS, source_name: "B", location: "Broad Street" },
      { ...CAROLERS, source_name: undefined, source_url: "https://www.c.example/x", location: "North Avenue" },
    );
    expect(result).toMatchObject({ created: 3, dropped: [] });
  });

  it("drops a same-day repeat in one push unless each showing has its own external_id", async () => {
    const evening = { ...CAROLERS, date: "2026-12-19T19:00", endDate: undefined };
    const repeat = await push(CAROLERS, evening);
    expect(repeat.accepted).toBe(1);
    expect(repeat.dropped).toEqual([expect.objectContaining({ index: 1, reason: expect.stringContaining("external_id") })]);
    expect(await push({ ...CAROLERS, external_id: "noon", title: "Choir" }, { ...evening, external_id: "evening", title: "Choir" }))
      .toMatchObject({ created: 2, dropped: [] });
  });

  it("never expires Instagram events or earlier web events that a push leaves out", async () => {
    await push(INSTAGRAM);
    await push(CAROLERS);
    for (let run = 0; run < 4; run += 1) await push({ ...CAROLERS, title: "Menorah Lighting", location: "Town Hall" });
    expect(listed().map(({ title, freshnessStatus }) => [title, freshnessStatus])).toEqual([
      ["Live Jazz Friday", "current"],
      ["Holiday Carolers and Jazz Trio", "current"],
      ["Menorah Lighting", "current"],
    ]);
  });

  it("holds an event another source already lists, and names it", async () => {
    const instagram = { ...INSTAGRAM, date: "2026-12-19T12:00", title: CAROLERS.title, location: CAROLERS.location, town: "Westfield" };
    await push(instagram);
    expect(await push(CAROLERS)).toMatchObject({
      created: 0, candidates: 1, safetyHeld: true, held: [{ index: 0, title: CAROLERS.title }],
    });
    expect(listed()).toHaveLength(1);
  });

  it("takes Instagram and web events in one push", async () => {
    expect(await push(INSTAGRAM, CAROLERS)).toMatchObject({ source: "muse-agent-instagram", accepted: 2, created: 2, held: [] });
    expect(listed().map(({ sourceId }) => sourceId)).toEqual(["muse-agent-instagram", "muse-agent-web"]);
  });

  it("keeps the date, place, and category checks", async () => {
    expect(await dropReason({ ...CAROLERS, date: "soon" })).toContain("not a parseable date-time");
    expect(await dropReason({ ...CAROLERS, date: "2026-11-01T12:00" })).toContain("more than 14 days in the past");
    expect(await dropReason({ ...CAROLERS, town: "Brooklyn" })).toContain("out of area");
    expect(await dropReason({ ...CAROLERS, category: "Nightlife" })).toContain("not a known category");
    expect(listed()).toEqual([]);
  });

  it("says what is wrong with the source", async () => {
    expect(await dropReason({ ...CAROLERS, source_name: undefined })).toContain("no source");
    expect(await dropReason({ ...CAROLERS, source_name: "!!!" })).toContain("no source");
    for (const source_url of ["http://example.com", "javascript:alert(1)", "https://user:pw@example.com", "nope", 7]) {
      expect(await dropReason({ ...CAROLERS, source_url })).toBe("source_url is not an https URL");
    }
    expect(await dropReason({ ...CAROLERS, external_id: 7 })).toContain("external_id must be text");
    for (const instagram_handle of [undefined, "mayor"]) {
      expect(await dropReason({ ...CAROLERS, instagram_handle, post_url: "https://example.com/weekly" })).toContain("leave out instagram_handle and post_url");
    }
  });

  it("keeps an event whose image it cannot use, and says so", async () => {
    const result = await push({ ...CAROLERS, image_url: "https://example.com/a.jpg" });
    expect(result.created).toBe(1);
    expect(result.images.failed[0].reason).toContain("only supported for Instagram");
  });
});
