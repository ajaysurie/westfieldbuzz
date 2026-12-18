import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchableEvent } from "@/lib/search/event-retrieval";
import { EVENT_COLLECTIONS, collectionBySlug, selectCollectionEvents, type CollectionSlug } from "@/lib/events/collections";
import { publishedEvent, TEST_NOW } from "@/test-events";

const store = vi.hoisted(() => ({ events: [] as SearchableEvent[], fail: false }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/server/event-query/firestore-event-repository", () => ({
  createFirestoreEventRepository: () => ({
    listPublishedEvents: async () => {
      if (store.fail) throw new Error("firestore down");
      return store.events;
    },
  }),
}));

import { GET } from "@/app/calendars/[feed]/route";
import CalendarsPage from "@/app/calendars/page";
import sitemap from "@/app/sitemap";
import CollectionPage from "@/components/CollectionPage";
import Footer from "@/components/Footer";

const ids = (slug: CollectionSlug, events: SearchableEvent[]) =>
  selectCollectionEvents(collectionBySlug(slug), events, TEST_NOW).map(({ id }) => id);

const getFeed = (feed: string) =>
  GET(new Request(`https://www.westfieldbuzz.com/calendars/${feed}`), { params: Promise.resolve({ feed }) });

const renderPage = async (slug: CollectionSlug) =>
  renderToStaticMarkup(await CollectionPage({ slug }));

beforeEach(() => {
  vi.useFakeTimers({ now: TEST_NOW, toFake: ["Date"] });
  store.fail = false;
  store.events = [
    publishedEvent({ id: "story", title: "Storytime", category: "Family & Kids", date: "2026-12-19T15:00:00Z", location: "Meeting Room", description: "Admission is free." }),
    publishedEvent({ id: "jazz", title: "Jazz Trio", category: "Music", location: "Hamilton Stage", description: "Tickets: $30" }),
    publishedEvent({ id: "fair", title: "Street Fair", location: "Downtown Cranford", date: "2026-12-20T17:00:00Z" }),
  ];
});

describe("selectCollectionEvents", () => {
  it("sorts events into the lists they qualify for", () => {
    expect(ids("kids-activities", store.events)).toEqual(["story"]);
    expect(ids("free-events", store.events)).toEqual(["story"]);
    expect(ids("date-night", store.events)).toEqual(["jazz"]);
    expect(ids("rainy-day", store.events)).toEqual(["story", "jazz"]);
  });

  it("leaves out events nobody can go to", () => {
    const kids = (id: string, overrides: Partial<SearchableEvent>) => publishedEvent({ id, title: `Craft ${id}`, category: "Family & Kids", ...overrides });
    expect(ids("kids-activities", [
      kids("cancelled", { status: "cancelled" }),
      kids("postponed", { status: "postponed" }),
      kids("sold-out", { availability: "sold-out" }),
      kids("sold-out-in-title", { title: "Craft Tea – SOLD OUT" }),
      kids("stale", { freshnessStatus: "stale" }),
      kids("over", { date: "2026-12-18T12:00:00Z", endDate: "2026-12-18T13:00:00Z" }),
      kids("open", {}),
    ])).toEqual(["open"]);
  });

  it("lists an event from two sources once", () => {
    const twin = { title: "Family Art Night", category: "Family & Kids" as const };
    expect(ids("kids-activities", [publishedEvent({ id: "a", ...twin }), publishedEvent({ id: "b", ...twin })])).toHaveLength(1);
  });

  it("keeps date night to grown-up evenings in Eastern time", () => {
    const music = (id: string, overrides: Partial<SearchableEvent>) => publishedEvent({ id, title: `Band ${id}`, category: "Music", ...overrides });
    expect(ids("date-night", [
      music("4pm", { date: "2026-12-19T21:00:00Z" }),
      music("5pm", { date: "2026-12-19T22:00:00Z" }),
      music("time-unknown", { date: "2026-12-20T05:00:00Z" }),
      music("family", { title: "Family Sing-Along" }),
      music("disney", { title: "Disney's Frozen at CDC Theatre", category: "Entertainment" }),
      music("train", { title: "The Polar Express in 35mm", category: "Entertainment" }),
    ])).toEqual(["5pm"]);
  });
});

describe.each(EVENT_COLLECTIONS)("/$slug", (collection) => {
  it("shows the same events on the page, in its JSON-LD, and in its feed", async () => {
    const expected = ids(collection.slug, store.events);
    expect(expected.length).toBeGreaterThan(0);

    const html = await renderPage(collection.slug);
    const linked = [...html.matchAll(/href="\/events\/([^"]+)"/g)].map((match) => match[1]);
    expect(linked).toEqual(expected);

    const list = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)![1]);
    expect(list["@type"]).toBe("ItemList");
    expect(list.itemListElement.map((entry: { item: { "@type": string; url: string } }) => [entry.item["@type"], entry.item.url]))
      .toEqual(expected.map((id) => ["Event", `https://www.westfieldbuzz.com/events/${id}`]));

    const calendar = await (await getFeed(`${collection.slug}.ics`)).text();
    expect([...calendar.matchAll(/^UID:(.+)@westfieldbuzz\.com\r$/gm)].map((match) => match[1])).toEqual(expected);
  });

  it("has its own route, title, canonical link, sitemap entry, signup form, and links to the other lists", async () => {
    const route = await import(`../../${collection.slug}/page.tsx`);
    expect(route.dynamic).toBe("force-dynamic");
    expect(route.default().props).toEqual({ slug: collection.slug });
    expect(route.metadata).toMatchObject({ title: collection.metaTitle, alternates: { canonical: `/${collection.slug}` } });

    const html = await renderPage(collection.slug);
    expect(html).toContain('aria-label="Friday email signup"');
    for (const { slug } of EVENT_COLLECTIONS) {
      expect(html.includes(`href="/${slug}"`)).toBe(slug !== collection.slug);
    }
    expect((await sitemap()).map(({ url }) => url)).toContain(`https://www.westfieldbuzz.com/${collection.slug}`);
  });

  it("is offered for Apple, Outlook, and Google on /calendars", () => {
    const html = renderToStaticMarkup(<CalendarsPage />);
    const webcal = `webcal://www.westfieldbuzz.com/calendars/${collection.slug}.ics`;
    expect(html).toContain(`href="${webcal}"`);
    expect(html).toContain(`href="https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}"`);
  });
});

describe("collection pages", () => {
  it("does not put the outdoor street scene on the indoor list", async () => {
    expect(await renderPage("rainy-day")).toContain('src="/header-rainy-day.webp"');
    expect(await renderPage("kids-activities")).toContain('src="/header-events.webp"');
  });

  it("escapes listing text inside the JSON-LD script", async () => {
    store.events = [publishedEvent({ title: "</script><script>alert(1)</script>", category: "Family & Kids" })];
    expect(await renderPage("kids-activities")).not.toContain("<script>alert");
  });

  it("says so when nothing qualifies, and errors instead when events can't load", async () => {
    store.events = [];
    expect(await renderPage("free-events")).toContain("Nothing confirmed right now");
    store.fail = true;
    await expect(renderPage("free-events")).rejects.toThrow();
  });
});

describe("collection feeds", () => {
  it("serves a named Eastern-time calendar with a refresh hint", async () => {
    const response = await getFeed("date-night.ics");
    const body = await response.text();
    expect(response.headers.get("Content-Type")).toBe("text/calendar; charset=utf-8");
    expect(body).toContain("X-WR-CALNAME:Westfield Buzz: Date night\r\n");
    expect(body).toContain("REFRESH-INTERVAL;VALUE=DURATION:PT6H");
    expect(body).toContain("BEGIN:VTIMEZONE\r\nTZID:America/New_York");
    expect(body).toContain("DTSTART;TZID=America/New_York:20261219T190000");
  });

  it("returns an error, not an empty calendar, when events can't load", async () => {
    store.fail = true;
    expect((await getFeed("date-night.ics")).status).toBe(503);
  });

  it("is a 404 for an unknown feed", async () => {
    expect((await getFeed("plumbers.ics")).status).toBe(404);
    expect((await getFeed("date-night")).status).toBe(404);
  });
});

it("links the calendars page from the footer, and keeps the all-events feed on it", () => {
  expect(renderToStaticMarkup(<Footer />)).toContain('href="/calendars"');
  expect(renderToStaticMarkup(<CalendarsPage />)).toContain('href="webcal://www.westfieldbuzz.com/calendar.ics"');
});
