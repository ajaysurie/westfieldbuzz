import { describe, expect, it } from "vitest";
import {
  collapseConsecutiveSlots,
  isRestrictedToNonHomeResidents,
  isVirtualOnlyEvent,
} from "../library-filters";
import type { SourceObservation } from "../types";

describe("isRestrictedToNonHomeResidents", () => {
  const restricted = (town: string, description: string, title = "Program") =>
    isRestrictedToNonHomeResidents({ town }, title, description);

  it.each([
    ["Chatham", "Chatham residents only"],
    ["Chatham", "Chatham library card required."],
    ["Chatham", "This class requires a Chatham library card."],
    ["Chatham", "A Chatham Library card is required to register."],
    ["Chatham", "Due to high demand, registration is limited to Chatham Borough and Chatham Township residents only."],
    ["Millburn", "Millburn cardholders only"],
    ["Millburn", "Open to Millburn residents only."],
    ["Millburn", "Open only to Millburn library cardholders."],
    ["Summit", "Summit residents only"],
    ["Summit", "The class is limited to people with a Summit library card (number beginning with 29547)."],
    ["Berkeley Heights", "Participants must be Berkeley Heights residents."],
    ["Scotch Plains", "For residents of Scotch Plains only."],
  ])("%s: skips %j", (town, description) => {
    expect(restricted(town, description)).toBe(true);
  });

  it("reads the title too", () => {
    expect(restricted("Summit", "", "Pottery (Summit residents only)")).toBe(true);
  });

  // Wording taken from the live feeds.
  it.each([
    ["Scotch Plains", "Registration will open on Monday to children who are residents of Scotch Plains only. Cardholders from other neighboring communities will open on Friday, January 1st."],
    ["Scotch Plains", "Registration opens Jan. 4 for Scotch Plains residents. Neighbors may register as a guest on Fri. Jan. 8."],
    ["Millburn", "Registration will be reserved for Millburn Library cardholders until 1 week before the program."],
    ["Millburn", "Millburn residents register with their Millburn library card. Registration will open to non-Millburn residents one week prior."],
    ["Millburn", "You do not need to be a resident to attend."],
    ["Millburn", "How to get a Green Card (Permanent Resident Card)."],
    ["Summit", "Union County residents only."],
    ["Chatham", "FREE with your library card."],
    ["Chatham", "Chatham Residents: join the Friends of the Library."],
    ["Chatham", "A Chatham library card is not required."],
    ["Chatham", "No Chatham library card required."],
  ])("%s: keeps %j", (town, description) => {
    expect(restricted(town, description)).toBe(false);
  });

  it("still skips when the text says non-residents may not come", () => {
    expect(restricted("Summit", "Summit residents only. Non-residents may not attend.")).toBe(true);
  });

  it("keeps Westfield's own residents-only programs", () => {
    expect(restricted("Westfield", "Limited to Westfield residents only.")).toBe(false);
  });
});

describe("isVirtualOnlyEvent", () => {
  it.each([
    ["Zoom class: Strength Training", "", false],
    ["Trivia Night (virtual)", "", false],
    ["Seth Fleisher", "VIRTUAL / ONLINE", false],
    ["Strength Training (Online only)", "", false],
    ["NJSL Webinar: Tax Planning", "", false],
    ["Trust the Answer?", "", true],
    ["Johannes Vermeer", "Online program", true],
  ])("skips %j at %j", (title, location, onlineFlag) => {
    expect(isVirtualOnlyEvent({ title, location, onlineFlag })).toBe(true);
  });

  it.each([
    ["Our Dynamic Sun", "Liss Meeting Room", true],
    ["Virtual Author Talk Watch Party", "Liss Meeting Room", true],
    ["Book Club (in person and on Zoom)", "", false],
    ["Hybrid Book Club via Zoom", "", false],
    ["Virtual Reality Night", "Teen Room", false],
    ["Chess Club", "", false],
  ])("keeps %j at %j", (title, location, onlineFlag) => {
    expect(isVirtualOnlyEvent({ title, location, onlineFlag })).toBe(false);
  });
});

describe("collapseConsecutiveSlots", () => {
  const slot = (id: string, start: string, end: string | null, extra: Partial<SourceObservation> = {}) => ({
    sourceEventId: id, title: "Paw Buddies", location: "Library", status: "scheduled",
    date: new Date(`2027-01-25T${start}:00Z`), endDate: end ? new Date(`2027-01-25T${end}:00Z`) : null, ...extra,
  }) as SourceObservation;
  const ids = (events: SourceObservation[]) => collapseConsecutiveSlots(events).map((event) => event.sourceEventId);

  it("spans the first start to the last end, whatever order the feed uses", () => {
    const merged = collapseConsecutiveSlots([slot("b", "18:15", "18:30"), slot("a", "18:00", "18:15"), slot("c", "18:30", "18:45")]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      sourceEventId: "a", date: new Date("2027-01-25T18:00:00Z"), endDate: new Date("2027-01-25T18:45:00Z"),
    });
  });

  it("keeps separate sessions, places, titles, and a cancelled slot apart", () => {
    expect(ids([slot("a", "14:00", "15:00"), slot("b", "19:00", "20:00")])).toEqual(["a", "b"]);
    expect(ids([slot("a", "14:00", "15:00"), slot("b", "15:00", "16:00", { location: "Annex" })])).toEqual(["a", "b"]);
    expect(ids([slot("a", "14:00", "15:00"), slot("b", "15:00", "16:00", { title: "Chess" })])).toEqual(["a", "b"]);
    expect(ids([slot("a", "14:00", "15:00"), slot("b", "15:00", "16:00", { status: "cancelled" })])).toEqual(["a", "b"]);
    expect(ids([slot("a", "14:00", null), slot("b", "15:00", "16:00")])).toEqual(["a", "b"]);
  });
});
