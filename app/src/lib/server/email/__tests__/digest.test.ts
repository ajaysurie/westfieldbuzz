import { describe, expect, it } from "vitest";
import {
  buildDigestEdition,
  issueLabelFor,
  selectDigestEvents,
} from "../digest";
import { emailProps } from "../delivery";
import {
  eventFixture,
  FRIDAY,
  preferencesFixture,
} from "./fixtures/digest-fixtures";

describe("Friday digest editions", () => {
  it("holds an edition when inventory is empty", () => {
    const edition = buildDigestEdition({ events: [], now: FRIDAY });

    expect(edition.status).toBe("held");
    expect(edition.holdReason).toBe("empty-inventory");
    expect(edition.genericEventIds).toEqual([]);
  });

  it("holds an edition when all upcoming inventory is stale", () => {
    const edition = buildDigestEdition({
      now: FRIDAY,
      events: [eventFixture({
        id: "stale",
        freshnessStatus: "stale",
        lastVerifiedAt: "2026-08-18T10:00:00.000Z",
      })],
    });

    expect(edition.status).toBe("held");
    expect(edition.holdReason).toBe("stale-inventory");
  });

  it("includes an event added weeks ago from an email, next to freshly checked ones", () => {
    const edition = buildDigestEdition({ now: FRIDAY, events: [
      eventFixture({ id: "crawled" }),
      eventFixture({ id: "email", sourceId: "muse-agent-web", lastVerifiedAt: "2026-07-21T10:00:00.000Z" }),
      eventFixture({ id: "unconfirmed", sourceId: "wml-libcal", lastVerifiedAt: "2026-07-21T10:00:00.000Z" }),
    ] });

    expect(edition.status).toBe("ready");
    expect(edition.genericEventIds.sort()).toEqual(["crawled", "email"]);
  });

  it("is still held when the crawlers stopped and only added events are left", () => {
    const old = "2026-07-21T10:00:00.000Z";
    const edition = buildDigestEdition({ now: FRIDAY, events: [
      eventFixture({ id: "email", sourceId: "muse-agent-web", lastVerifiedAt: old }),
      eventFixture({ id: "crawled", lastVerifiedAt: old }),
    ] });

    expect(edition).toMatchObject({ status: "held", holdReason: "stale-inventory", genericEventIds: [] });
  });

  it("links an event that has no source link to its own page", () => {
    const edition = buildDigestEdition({ now: FRIDAY, events: [eventFixture({ id: "email", sourceUrl: "" }), eventFixture({ id: "web" })] });
    const props = emailProps({
      edition, eventIds: ["email", "web"], personalized: false, siteOrigin: "https://www.westfieldbuzz.com",
      unsubscribePageUrl: "https://example.com/u", oneClickUnsubscribeUrl: "https://example.com/o",
    });
    expect(props.events.map(({ url }) => url)).toEqual(["https://www.westfieldbuzz.com/events/email", "https://events.example/web"]);
  });

  it("retains weather-dependent events in the digest inventory", () => {
    const edition = buildDigestEdition({
      now: FRIDAY,
      events: [eventFixture({ id: "weather", status: "weather-dependent" })],
    });

    expect(edition.status).toBe("ready");
    expect(edition.candidateEvents[0]?.status).toBe("weather-dependent");
  });

  it("falls back to the frozen generic list when personalization has too few matches", () => {
    const events = [
      eventFixture({ id: "music", category: "Music", town: "Cranford" }),
      eventFixture({ id: "market", category: "Markets", town: "Summit" }),
      eventFixture({ id: "history", category: "History", town: "Scotch Plains" }),
      eventFixture({ id: "food", category: "Food & Drink", town: "Garwood" }),
    ];
    const edition = buildDigestEdition({ now: FRIDAY, events });
    const selection = selectDigestEvents(
      edition,
      preferencesFixture({ towns: [], interests: ["Music"] }),
      true
    );

    expect(selection.reason).toBe("insufficient-matches");
    expect(selection.personalized).toBe(false);
    expect(selection.eventIds).toEqual(edition.genericEventIds);
  });

  it("ranks personalized matches deterministically from frozen event facts", () => {
    const events = [
      eventFixture({ id: "later", title: "Later music", category: "Music", date: "2026-08-23T14:00:00.000Z" }),
      eventFixture({ id: "local", title: "Local music", category: "Music", town: "Westfield" }),
      eventFixture({ id: "early", title: "Early music", category: "Music", date: "2026-08-22T13:00:00.000Z" }),
      eventFixture({ id: "generic", category: "History", town: "Summit" }),
    ];
    const edition = buildDigestEdition({ now: FRIDAY, events });
    const preferences = preferencesFixture({ interests: ["Music"], towns: ["Westfield"] });

    const first = selectDigestEvents(edition, preferences, true);
    const second = selectDigestEvents(edition, preferences, true);

    expect(first).toEqual(second);
    expect(first.personalized).toBe(true);
    expect(first.eventIds).toEqual(["early", "local", "later"]);
  });
});

describe("issueLabelFor", () => {
  it("names a single day once", () => {
    // Friday 7 AM and 7 PM Eastern on December 11, 2026.
    expect(issueLabelFor(new Date("2026-12-11T12:00:00Z"), new Date("2026-12-12T00:00:00Z"))).toBe("December 11");
  });

  it("shortens a range inside one month", () => {
    expect(issueLabelFor(new Date("2026-12-11T12:00:00Z"), new Date("2026-12-18T23:00:00Z"))).toBe("December 11 to 18");
  });

  it("names both months across a month boundary", () => {
    expect(issueLabelFor(new Date("2026-12-28T12:00:00Z"), new Date("2027-01-03T18:00:00Z"))).toBe("December 28 to January 3");
  });
});
