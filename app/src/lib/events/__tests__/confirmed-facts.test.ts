import { describe, expect, it } from "vitest";
import { isConfirmedFree, isConfirmedIndoor } from "@/lib/events/confirmed-facts";
import { publishedEvent } from "@/test-events";

describe("isConfirmedFree", () => {
  it.each([
    "Free and open to the public, 10 AM - 4 PM daily.",
    "Admission is free; registration is required.",
    "Tickets: FREE (Registration Required)",
    "Doors: 9:30 AM Show: 10 AM Free Event – Tickets Required",
    "8–11 pm; No cover",
    "A free, community open house for the infant program.",
    "Join us for a free concert on the green.",
  ])("accepts a listing that says so: %s", (description) => {
    expect(isConfirmedFree(publishedEvent({ description }))).toBe(true);
  });

  it.each([
    "",
    "FREE Popcorn (one per person) before the movie.",
    "Feel free to bring a bag lunch.",
    "Celebrate with free parking and free kids activities.",
    "Free admission for members.",
    "Admission is free with a museum pass.",
    "Admission is free for children under 3.",
    "Free event parking behind the theater.",
    "This is not a free event.",
    "Find a location free from distractions.",
    "Ages 9-12, free.",
  ])("leaves out a listing that does not: %s", (description) => {
    expect(isConfirmedFree(publishedEvent({ description }))).toBe(false);
  });

  it("lets a price outweigh a claim of free", () => {
    expect(isConfirmedFree(publishedEvent({ description: "Admission is free. VIP seats $25." }))).toBe(false);
    expect(isConfirmedFree(publishedEvent({ isFree: true, description: "Tickets $10." }))).toBe(false);
    expect(isConfirmedFree(publishedEvent({ isFree: false, description: "Admission is free." }))).toBe(false);
  });

  it("trusts the stored field unless its evidence is marked unknown", () => {
    expect(isConfirmedFree(publishedEvent({ isFree: true }))).toBe(true);
    expect(isConfirmedFree(publishedEvent({ isFree: true, factEvidence: { cost: "unknown" } }))).toBe(false);
  });
});

describe("isConfirmedIndoor", () => {
  it.each(["UCPAC Main Stage", "Hamilton Stage", "Liss Meeting Room", "Cranford Theater", "Paper Mill Playhouse"])(
    "accepts a named indoor space: %s",
    (location) => expect(isConfirmedIndoor(publishedEvent({ location }))).toBe(true),
  );

  it.each(["Reeves-Reed Arboretum", "Downtown Summit", "Scotch Plains Public Library", "Main Stage", "Echo Lake Amphitheater", ""])(
    "leaves out a place that does not settle it: %s",
    (location) => expect(isConfirmedIndoor(publishedEvent({ location }))).toBe(false),
  );

  it("rejects contradicting evidence", () => {
    const location = "Cranford Theater";
    expect(isConfirmedIndoor(publishedEvent({ location, environment: "outdoor" }))).toBe(false);
    expect(isConfirmedIndoor(publishedEvent({ location, status: "weather-dependent" }))).toBe(false);
    expect(isConfirmedIndoor(publishedEvent({ location, description: "Outdoor screening, rain or shine" }))).toBe(false);
    expect(isConfirmedIndoor(publishedEvent({ location: "Meeting Room", title: "Book club on Zoom" }))).toBe(false);
  });

  it("trusts the stored field", () => {
    expect(isConfirmedIndoor(publishedEvent({ environment: "indoor" }))).toBe(true);
    expect(isConfirmedIndoor(publishedEvent({ environment: "indoor", factEvidence: { environment: "unknown" } }))).toBe(false);
  });
});
