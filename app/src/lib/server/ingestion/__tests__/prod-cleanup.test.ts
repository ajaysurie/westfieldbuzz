import { Timestamp, type Firestore } from "firebase-admin/firestore";
import { describe, expect, it } from "vitest";
import { stableContentEventId } from "../adapters";
import { sourceRecordId } from "../firestore-repository";
import { applyCleanup, loadCleanupPlan } from "../prod-cleanup";
import { FakeFirestore } from "./fake-firestore";

const now = new Date("2026-12-31T18:00:00Z");
const UUID = "e29bbec2-56b4-43c5-8035-f46d1b698854";

function database(events: Record<string, object>, others: Record<string, object> = {}) {
  const db = new FakeFirestore();
  for (const [id, event] of Object.entries(events)) {
    db.seed(`events/${id}`, {
      title: "Winter Gala", description: "", date: Timestamp.fromDate(new Date("2027-01-10T00:00:00Z")), endDate: null,
      location: "Rialto Center", town: "Westfield", sourceId: "westfield-llm-search", sourceEventId: id,
      sourceUrl: `https://${id}.example/gala`, publicationStatus: "published", freshnessStatus: "current",
      lastVerifiedAt: Timestamp.fromDate(now), identityFingerprint: `fp-${id}`, ...event,
    });
    db.seed(`eventFingerprintRegistry/fp-${id}`, { eventId: id });
  }
  for (const [path, value] of Object.entries(others)) db.seed(path, value);
  return db;
}
const plan = (db: FakeFirestore) => loadCleanupPlan(db as unknown as Firestore, now);
async function clean(db: FakeFirestore) {
  const planned = await plan(db);
  await applyCleanup(db as unknown as Firestore, planned);
  return planned;
}
const status = (db: FakeFirestore, id: string) => db.read(`events/${id}`)?.publicationStatus;

describe("production cleanup", () => {
  it("only reads while planning", async () => {
    const db = database({ a: {}, b: { sourceId: "ucpac-tribe" } });
    const before = structuredClone([...db.documents.keys()]);
    expect((await plan(db)).duplicates).toHaveLength(1);
    expect([...db.documents.keys()]).toEqual(before);
    expect(status(db, "a")).toBe("published");
  });

  it("repairs links that point at the calendar feed", async () => {
    const feed = "/common/modules/iCalendar/iCalendar.aspx?feed=calendar&catID=27";
    const event = { sourceId: "cranford-community-ical", town: "Cranford", sourceUrl: feed };
    const db = database({
      linked: { ...event, title: "Day of Service", description: "https://www.cranfordnj.org/calendar.aspx?EID=525" },
      bare: { ...event, title: "Tree Lighting" },
    });
    await clean(db);
    expect(db.read("events/linked")!.sourceUrl).toBe("https://www.cranfordnj.org/calendar.aspx?EID=525");
    expect(db.read("events/bare")!.sourceUrl).toBe("https://www.cranfordnj.org/calendar.aspx");
  });

  it("keeps the structured feed's listing over the page reader's, and that over web search's", async () => {
    const db = database({
      a_search: {}, b_extract: { sourceId: "wcp-theatre-llm" }, c_feed: { sourceId: "wml-libcal" },
    });
    await clean(db);
    expect(["a_search", "b_extract", "c_feed"].map((id) => status(db, id))).toEqual(["suppressed", "suppressed", "published"]);
    expect(db.read("events/a_search")).toMatchObject({ suppressedBy: "cleanup-prod-data", suppressionReason: "same-listing: c_feed" });
    expect(db.read("eventFingerprintRegistry/fp-a_search")).toBeUndefined();
    expect(db.read("eventFingerprintRegistry/fp-c_feed")).toBeDefined();
  });

  it("hands a shared identity claim to the listing it keeps", async () => {
    const db = database({ search: { identityFingerprint: "shared" }, z_feed: { sourceId: "wml-libcal", identityFingerprint: "shared" } },
      { "eventFingerprintRegistry/shared": { eventId: "search", sourceId: "westfield-llm-search" } });
    await clean(db);
    expect(db.read("eventFingerprintRegistry/shared")).toMatchObject({ eventId: "z_feed", sourceId: "wml-libcal" });
  });

  it("removes listings that cite this site, but not an operator's own entry", async () => {
    const own = "https://www.westfieldbuzz.com/events/1";
    const db = database({
      cited: { title: "Drop-in New Year Crafts", sourceUrl: own },
      manual: { title: "Block Party", sourceId: "manual-admin", sourceUrl: own },
    });
    await clean(db);
    expect([status(db, "cited"), status(db, "manual")]).toEqual(["suppressed", "published"]);
  });

  it("does not let a listing the site already hides displace one it shows", async () => {
    const db = database({ shown: {}, hidden: { sourceId: "wml-libcal", freshnessStatus: "stale" } });
    expect((await plan(db)).duplicates).toEqual([]);
  });

  it("leaves past events and two showings from one feed alone", async () => {
    const past = Timestamp.fromDate(new Date("2026-12-20T00:00:00Z"));
    const db = database({
      old1: { date: past }, old2: { date: past, sourceId: "wml-libcal" },
      matinee: { sourceId: "ucpac-tribe", title: "Annie", date: Timestamp.fromDate(new Date("2027-01-09T19:00:00Z")) },
      evening: { sourceId: "ucpac-tribe", title: "Annie" },
    });
    expect((await plan(db)).duplicates).toEqual([]);
  });

  it("joins Paw Buddies slots into the first one", async () => {
    const slot = (minute: number) => ({
      title: "Paw Buddies (Grades K-5)", sourceId: "scotch-plains-library-rss", town: "Scotch Plains", location: "Scotch Plains Public Library",
      date: Timestamp.fromDate(new Date(Date.UTC(2027, 0, 25, 23, minute))),
      endDate: Timestamp.fromDate(new Date(Date.UTC(2027, 0, 25, 23, minute + 15))),
    });
    const db = database({ d: slot(0), c: slot(15), b: slot(30), a: slot(45) });
    await clean(db);
    expect(["d", "c", "b", "a"].map((id) => status(db, id))).toEqual(["published", "suppressed", "suppressed", "suppressed"]);
    expect((db.read("events/d")!.endDate as Timestamp).toDate().toISOString()).toBe("2027-01-26T00:00:00.000Z");
  });

  it("clears the school calendar's random-ID events, evidence, claims, and candidates", async () => {
    const school = { sourceId: "westfield-schools-ical", title: "Band Night", location: "WHS" };
    const candidate = { sourceId: "westfield-schools-ical", reason: "existing-event-conflict", reviewStatus: "pending" };
    const db = database({ school: { ...school, sourceEventId: UUID }, current: { ...school, title: "Play", sourceEventId: "content:x" } }, {
      "eventSources/evidence": { eventId: "school" },
      "eventSources/evidence/revisions/1": {},
      "eventSources/other": { eventId: "current" },
      "eventCandidates/1": candidate,
      "eventCandidates/2": { ...candidate, reviewStatus: "rejected" },
      "eventCandidates/3": { ...candidate, sourceId: "wml-libcal" },
      "eventCandidates/4": { ...candidate, reason: "possible-cross-source-duplicate" },
    });
    await clean(db);
    expect(db.documentsIn("events").map(([path]) => path)).toEqual(["events/current"]);
    expect([...db.documents.keys()].filter((path) => path.startsWith("eventSources"))).toEqual(["eventSources/other"]);
    expect(db.read("eventFingerprintRegistry/fp-school")).toBeUndefined();
    expect(db.documentsIn("eventCandidates").map(([path]) => path.at(-1))).toEqual(["2", "3", "4"]);
  });

  it("keeps school events someone saved or an operator hid, under the ID the next crawl will use", async () => {
    const school = { sourceId: "westfield-schools-ical", sourceEventId: UUID, location: "WHS" };
    const allDay = {
      ...school, title: "Fall Fair",
      date: Timestamp.fromDate(new Date("2027-01-15T00:00:00Z")), endDate: Timestamp.fromDate(new Date("2027-01-16T00:00:00Z")),
    };
    const db = database(
      { saved: { ...school, title: "Band Night" }, hidden: { ...allDay, publicationStatus: "suppressed" } },
      { "users/u/savedEvents/saved": { eventId: "saved" }, [`eventSources/${sourceRecordId("westfield-schools-ical", UUID)}`]: { eventId: "saved" } },
    );
    await clean(db);
    expect(db.read("events/saved")!.sourceEventId).toBe(
      stableContentEventId({ start: new Date("2027-01-10T00:00:00Z"), title: "Band Night", location: "WHS" }));
    expect(db.read("events/hidden")).toMatchObject({
      publicationStatus: "suppressed",
      sourceEventId: stableContentEventId({ start: new Date("2027-01-15T05:00:00Z"), title: "Fall Fair", location: "WHS" }),
    });
    expect(db.documentsIn("eventSources")).toEqual([]);
  });

  it("clears events from replaced sources so the new feeds can publish them, except saved ones", async () => {
    const db = database(
      { gone: { sourceId: "fanwood-library-llm" }, saved: { sourceId: "vacnj-llm", title: "Zine Workshop" } },
      { "users/u/savedEvents/saved": { eventId: "saved" } },
    );
    const planned = await clean(db);
    expect(db.read("events/gone")).toBeUndefined();
    expect(db.read("events/saved")).toBeDefined();
    expect(planned.keptForSaves.map((event) => event.eventId)).toEqual(["saved"]);
  });

  it("finds nothing left on a second run", async () => {
    const db = database({
      a: {}, b: { sourceId: "wml-libcal" }, school: { sourceId: "westfield-schools-ical", title: "Band", sourceEventId: UUID },
      link: { title: "Fair", sourceId: "cranford-community-ical", sourceUrl: "/common/modules/iCalendar/iCalendar.aspx" },
    });
    await clean(db);
    expect(await plan(db)).toEqual({
      urlFixes: [], duplicates: [], extensions: [], deletions: [], rekeys: [], keptForSaves: [], staleCandidateIds: [],
    });
  });
});
