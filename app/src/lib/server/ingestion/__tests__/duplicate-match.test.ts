import { describe, expect, it } from "vitest";
import { canonicalSourceUrl, eventPageUrl, isSameListing } from "../duplicate-match";

describe("canonicalSourceUrl", () => {
  it("ignores scheme, www, host case, tracking parameters, and a trailing slash", () => {
    for (const url of [
      "https://ucpac.org/event/gala/",
      "http://www.UCPAC.org/event/gala?utm_source=x&utm_medium=y&fbclid=z",
    ]) expect(canonicalSourceUrl(url)).toBe("ucpac.org/event/gala");
  });

  it("keeps the parameters that identify an event", () => {
    expect(canonicalSourceUrl("https://www.cranfordnj.org/calendar.aspx?EID=525")).toBe("cranfordnj.org/calendar.aspx?EID=525");
    expect(canonicalSourceUrl("not a url")).toBeNull();
  });
});

describe("eventPageUrl", () => {
  it.each([
    "https://westfieldbuzz.com", "https://papermill.org/26-27_season/", "https://rialto.example/",
    "https://rialto.example/events", "https://rialto.example/whats-on/", "https://www.westfieldnj.gov/calendar.aspx",
    "https://www.instagram.com/p/AAA111/", "",
  ])("treats %j as a page about many events", (url) => expect(eventPageUrl(url)).toBeNull());

  it.each([
    "https://rialto.example/events/winter-gala", "https://www.cranfordnj.org/calendar.aspx?EID=525",
    "https://scotlib.events.mylibrary.digital/event?id=1",
  ])("treats %j as one event's page", (url) => expect(eventPageUrl(url)).not.toBeNull());
});

describe("isSameListing", () => {
  const show = {
    title: "The Nutcracker", date: new Date("2027-01-09T00:00:00Z"), // Jan 8, 7 PM Eastern
    location: "Hamilton Stage", town: "Rahway", sourceUrl: "https://ucpac.org/event/nutcracker/",
  };

  it("matches one event page on one Eastern day, whatever the title says", () => {
    const other = { ...show, title: "Nutcracker 2027", location: "Rahway", sourceUrl: "https://www.ucpac.org/event/nutcracker?utm_source=patch" };
    expect(isSameListing(show, other)).toBe(true);
    expect(isSameListing(show, { ...other, date: new Date("2027-01-08T15:00:00Z") })).toBe(true);
    expect(isSameListing(show, { ...other, date: new Date("2027-01-09T19:00:00Z") })).toBe(false);
  });

  it("matches title and day when the venue or the town agrees", () => {
    const elsewhere = { ...show, sourceUrl: "https://patch.example/nutcracker" };
    expect(isSameListing(show, { ...elsewhere, title: "THE NUTCRACKER!", town: "Westfield", location: "Hamilton Stage, 360 Hamilton St., Rahway, NJ" })).toBe(true);
    expect(isSameListing(show, { ...elsewhere, town: "Westfield", location: "UCPAC Hamilton Stage" })).toBe(true);
    expect(isSameListing(show, { ...elsewhere, town: "Rahway", location: "Union County Performing Arts Center" })).toBe(true);
    expect(isSameListing(show, { ...elsewhere, town: "Westfield", location: "Westfield High School" })).toBe(false);
  });

  it("does not match two libraries' own children's rooms", () => {
    const storytime = { ...show, title: "Baby Storytime", location: "Children's Room", town: "Westfield", sourceUrl: "https://a.example/e/1" };
    expect(isSameListing(storytime, { ...storytime, town: "Millburn", sourceUrl: "https://b.example/e/1" })).toBe(false);
  });
});
