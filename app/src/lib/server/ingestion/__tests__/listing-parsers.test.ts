import { describe, expect, it } from "vitest";
import { fetchSourceEvents, stripHtml } from "../adapters";
import {
  mergeRepeatedPosts,
  monthPageUrls,
  parseEventsBookingMonth,
  parseJEventsList,
  parsePatchCalendar,
  parseRunSignUp,
} from "../listing-parsers";
import { makeIngestionWindow } from "../runner";
import { sourceById } from "../source-registry";

const window = makeIngestionWindow({ fromLocalDate: "2027-01-01", toLocalDate: "2027-04-30" });
const patch = sourceById("patch-calendars")!;

interface Post { id?: string; title: string; displayDate: string; body?: string; address?: Record<string, string> }

function patchPage(posts: Post[], hasMore = false): string {
  const events = posts.map((post, index) => ({
    id: post.id ?? `p${index}`,
    canonicalUrl: `/new-jersey/westfield/calendar/event/${index}`,
    body: "",
    address: { name: "Temple Sholom", streetAddress: "1925 Lake Ave", city: "Scotch Plains" },
    ...post,
  }));
  const data = { props: { pageProps: { mainContent: { nativeEvents: { events: { "1": events }, hasMore } } } } };
  return `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`;
}

describe("parsePatchCalendar", () => {
  it("reads events with the town from the event's own address", () => {
    const { events, layoutValid, incomplete } = parsePatchCalendar(
      patch, patchPage([{ title: "White Elephant Auction", displayDate: "2027-01-10T00:00:00.000Z" }]), window, stripHtml
    );
    expect(layoutValid).toBe(true);
    expect(incomplete).toBe(false);
    expect(events).toEqual([expect.objectContaining({
      title: "White Elephant Auction",
      town: "Scotch Plains",
      location: "Temple Sholom, 1925 Lake Ave, Scotch Plains",
      date: new Date("2027-01-10T00:00:00.000Z"),
      sourceUrl: "https://patch.com/new-jersey/westfield/calendar/event/0",
    })]);
  });

  it("skips posts from out of the area, with no address, or held online", () => {
    const displayDate = "2027-01-10T20:00:00.000Z";
    const { events } = parsePatchCalendar(patch, patchPage([
      { title: "Furniture Liquidation", displayDate, address: { name: "Costco", streetAddress: "100 Grand Ave", city: "North Brunswick Township" } },
      { title: "Season Premiere", displayDate, address: { name: "Mortenveld Productions" } },
      { title: "Heart Health", displayDate, address: { name: "Virtual" } },
    ]), window, stripHtml);
    expect(events).toEqual([]);
  });

  it("does not publish Patch's 9 AM filler as a start time", () => {
    const starts = parsePatchCalendar(patch, patchPage([
      { title: "Filler", displayDate: "2027-01-12T14:00:00.000Z", body: "Registration closes at 5 PM." },
      { title: "Filler in summer time", displayDate: "2027-03-16T13:00:00.000Z" },
      { title: "Real time", displayDate: "2027-01-12T14:30:00.000Z" },
    ]), window, stripHtml).events.map((event) => event.date.toISOString());
    expect(starts).toEqual(["2027-01-12T05:00:00.000Z", "2027-03-16T04:00:00.000Z", "2027-01-12T14:30:00.000Z"]);
  });

  it("leaves library and Westfield YMCA events to their own sites", () => {
    const { events } = parsePatchCalendar(patch, patchPage([
      { title: "Book Club", displayDate: "2027-01-12T20:00:00.000Z", address: { name: "New Providence Memorial Library", streetAddress: "377 Elkwood Ave", city: "New Providence" } },
      { title: "Early Learning Center YMCA Open House", displayDate: "2027-01-12T20:00:00.000Z", address: { streetAddress: "170 Elm St", city: "Westfield" } },
      { title: "Minicourse", displayDate: "2027-01-12T20:00:00.000Z", address: { name: "Madison Public Library", streetAddress: "39 Keep St", city: "Madison" } },
    ]), window, stripHtml);
    expect(events.map((event) => event.title)).toEqual(["Minicourse"]);
  });

  it("fails closed when the page no longer embeds its calendar", () => {
    expect(parsePatchCalendar(patch, "<html></html>", window, stripHtml).layoutValid).toBe(false);
  });

  it("does not treat a cut-off list as proof that other events were removed", async () => {
    const fetchImpl = (async () => new Response(
      patchPage([{ title: "Auction", displayDate: "2027-01-10T00:00:00.000Z" }], true),
      { status: 200, headers: { "content-type": "text/html" } }
    )) as unknown as typeof fetch;
    const result = await fetchSourceEvents({ source: patch, window, fetchImpl });
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(1);
    expect(result.complete).toBe(false);
  });
});

describe("mergeRepeatedPosts", () => {
  const post = (title: string, time: string, location = "214 Springfield Ave, Summit") =>
    ({ title, date: new Date(time), location, town: location.split(", ").at(-1) }) as Parameters<typeof mergeRepeatedPosts>[0][number];

  it("joins one event posted under several titles and keeps the known time", () => {
    const merged = mergeRepeatedPosts([
      post("Mahjong and Mimosas", "2027-01-11T05:00:00.000Z"),
      post("Kick off the New Year with Mahjong Mondays and Mimosas!!!", "2027-01-11T17:00:00.000Z"),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].date.toISOString()).toBe("2027-01-11T17:00:00.000Z");
  });

  it("joins titles that differ by a word at the same place and time", () => {
    const place = "1307 Springfield Ave, New Providence";
    expect(mergeRepeatedPosts([
      post("Summit Old Guard Speaker Program - Inventing Tomorrow: Exploring Star Trek\u2019s Lasting Pop Culture and", "2027-01-26T14:30:00.000Z", place),
      post("Inventing Tomorrow: Exploring Star Trek\u2019s Lasting Legacy", "2027-01-26T14:30:00.000Z", place),
    ])).toHaveLength(1);
  });

  it("keeps two sessions on one day, and the same street in two towns", () => {
    expect(mergeRepeatedPosts([
      post("Pottery Workshop", "2027-01-16T15:00:00.000Z"),
      post("Pottery Workshop", "2027-01-16T19:00:00.000Z"),
      post("Pottery Workshop", "2027-01-16T15:00:00.000Z", "214 Springfield Ave, Cranford"),
    ])).toHaveLength(3);
  });

  it("keeps different events at one address, and one event on two days", () => {
    expect(mergeRepeatedPosts([
      post("Winter Art Workshop: Painting", "2027-01-16T15:00:00.000Z"),
      post("Winter Art Workshop: Sculpture", "2027-01-16T15:00:00.000Z"),
      post("Creating Penguins", "2027-01-16T15:00:00.000Z"),
      post("Yoga for Immunity", "2027-01-16T18:00:00.000Z"),
      post("Creating Penguins", "2027-01-23T15:00:00.000Z"),
    ])).toHaveLength(5);
  });
});

describe("library calendar pages", () => {
  it("reads Springfield's special events and leaves out virtual ones", () => {
    const row = (date: string, href: string, title: string) =>
      `<span class="mod_events_latest_date">${date}</span> - <span class="mod_events_latest_date"></span><br />
       <span class="mod_events_latest_content"><a href="${href}"  target="_top" >${title}</a></span>`;
    const { events } = parseJEventsList(sourceById("springfield-library-jevents")!, [
      row("Wed Jan 06, 2027 @ 7:30PM", "/calendar/1", "Knife Skills (VIRTUAL)"),
      row("Sun Jan 10, 2027 @ 2:00PM", "/calendar/2", "A Love Affair With The Movies In Concert"),
    ].join("\n"), window, stripHtml);
    expect(events).toEqual([expect.objectContaining({
      title: "A Love Affair With The Movies In Concert",
      town: "Springfield",
      date: new Date("2027-01-10T19:00:00.000Z"),
      sourceUrl: "https://sfplnj.org/calendar/2",
    })]);
  });

  it("reads Mountainside's start and end times from the calendar tooltip", () => {
    const tooltip = `<table><tr><td><strong>Event</strong></td><td>Toddler Tales</td></tr>
      <tr><td><strong>Event Date</strong></td><td>01-05-2027 10:30 am</td></tr>
      <tr><td><strong>Event End Date</strong></td><td>01-05-2027 11:00 am</td></tr></table>`
      .replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const { events, errors } = parseEventsBookingMonth(
      sourceById("mountainside-library-calendar")!,
      `<div class="eb-calendar"><a class="eb_event_link eb-calendar-tooltip" href="/programs/toddler-tales" title="${tooltip}">x</a></div>`,
      window, stripHtml
    );
    expect(errors).toEqual([]);
    expect(events).toEqual([expect.objectContaining({
      title: "Toddler Tales",
      date: new Date("2027-01-05T15:30:00.000Z"),
      endDate: new Date("2027-01-05T16:00:00.000Z"),
    })]);
  });

  it("files programs for young children under Family & Kids", () => {
    const row = (title: string) => `<span class="mod_events_latest_date">Sun Jan 10, 2027 @ 2:00PM</span><a href="/${title.length}" >${title}</a>`;
    const titles = ["Baby Bounce (Ages 0-18mo)", "Stories and Songs (Ages 3-6)", "Lego (Grades K-2)", "Scarf Dyeing (Ages 14+)", "Mah Jongg Open Play"];
    const { events } = parseJEventsList(sourceById("springfield-library-jevents")!, titles.map(row).join(""), window, stripHtml);
    expect(events.map((event) => event.category === "Family & Kids")).toEqual([true, true, true, false, false]);
  });

  it("asks for every month in the window, across a year end", () => {
    const urls = monthPageUrls("https://x.org/cal", { ...window, fromLocalDate: "2026-12-15", toLocalDate: "2027-02-01" });
    expect(urls.map((url) => new URL(url).search)).toEqual(["?month=12&year=2026", "?month=1&year=2027", "?month=2&year=2027"]);
  });
});

describe("parseRunSignUp", () => {
  const race = (overrides: Record<string, unknown>) => ({ race: {
    race_id: 1, name: "Cupid's Chase 5K", is_draft_race: "F", is_private_race: "F", url: "https://runsignup.com/Race/1",
    address: { street: "Tamaques Park", street2: null, city: "Westfield" },
    events: [
      { start_time: "2/13/2027 10:00", distance: "5K", event_type: "running_race" },
      { start_time: "2/13/2027 09:30", distance: "1K", event_type: "running_race" },
    ],
    ...overrides,
  } });

  it("lists a race once, at its first start", () => {
    const { events } = parseRunSignUp(sourceById("runsignup-races")!, { races: [race({})] }, window, stripHtml);
    expect(events).toEqual([expect.objectContaining({
      title: "Cupid's Chase 5K", town: "Westfield", category: "Sports & Recreation",
      date: new Date("2027-02-13T14:30:00.000Z"),
    })]);
  });

  it("skips virtual races, listings that are not races, and far towns", () => {
    const { events } = parseRunSignUp(sourceById("runsignup-races")!, { races: [
      race({ name: "New Year's Day Virtual 5K" }),
      race({ events: [{ start_time: "2/13/2027 05:45", distance: null, event_type: "fundraising_ride" }] }),
      race({ address: { street: "350 Wild Ave", city: "Staten Island" } }),
    ] }, window, stripHtml);
    expect(events).toEqual([]);
  });
});
