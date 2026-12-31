import { easternDateKey } from "../../events/weekend";
import { normalizeWhitespace } from "../../events/normalize";
import { canonicalIdentityText } from "./identity";
import type { EventSourcePolicy, SourceObservation } from "./types";

const VIRTUAL =
  /\b(zoom|virtual(?!\s+reality)|online only|online event|online program|webinar)\b/i;
const IN_PERSON = /\b(hybrid|in[- ]person|watch party)\b/i;

/**
 * Whether a library program can only be attended from a screen.
 *
 * `onlineFlag` is the feed's own marker. LibCal also sets it on hybrid talks
 * held in a real room, so a named physical room outweighs the flag.
 */
export function isVirtualOnlyEvent(input: {
  title: string;
  location: string;
  onlineFlag?: boolean;
}): boolean {
  const listing = `${input.title} ${input.location}`;
  if (IN_PERSON.test(listing)) return false;
  if (VIRTUAL.test(listing)) return true;
  const hasRoom = Boolean(input.location.trim()) && !/\bonline\b/i.test(input.location);
  return input.onlineFlag === true && !hasRoom;
}

/**
 * Libraries often give residents a head start and then open registration to
 * everyone else, in wording that otherwise reads as a restriction: "will open
 * Monday to residents of Scotch Plains only. Cardholders from neighboring
 * communities will open on Friday."
 */
const OPENS_TO_OTHERS = new RegExp(
  [
    "\\b(?:neighbou?r(?:s|ing)?|nearby towns?|surrounding (?:towns?|communities)|other (?:towns?|communities))\\b",
    "(?<!\\b(?:not open to|no|excludes?|excluding) )\\bnon-?\\s?(?:[a-z]+ )?residents?\\b(?! (?:are not|may not|can ?not|can't))",
    "\\bas an? [\"“']?guests?\\b",
    "\\buntil \\w+ (?:days?|weeks?) (?:before|prior)\\b",
    "\\b(?:do|does) not (?:need|have) to be an? (?:\\w+ )?resident\\b",
  ].join("|"),
  "i"
);

/**
 * True when a library outside Westfield limits a program to its own town's
 * residents or cardholders, so a Westfield reader could not attend.
 */
export function isRestrictedToNonHomeResidents(
  source: Pick<EventSourcePolicy, "town">,
  title: string,
  description: string
): boolean {
  if (source.town.trim().toLowerCase() === "westfield") return false;
  const listing = normalizeWhitespace(`${title}. ${description}`)
    .replace(/\b(twp|boro)\./gi, "$1");
  if (OPENS_TO_OTHERS.test(listing)) return false;

  const town = `\\b${source.town.trim().split(/\s+/).join("\\s+")}\\b`;
  const near = "(?:(?!\\bnot\\b)[^.!?;]){0,60}?";
  const holders = "(?:residents?|(?:library\\s+)?card\\s?holders?)";
  const card = "library\\s+card\\b";
  return [
    `${town}${near}\\b${holders}\\s+only\\b`,
    `\\b${holders}\\s+of\\s+${town}\\s+only\\b`,
    `\\b(?:only|exclusively)\\s+(?:open\\s+)?(?:to|for)\\b${near}${town}${near}\\b(?:${holders}|${card})`,
    `\\b(?:limited|restricted)\\s+to\\b${near}${town}${near}\\b(?:${holders}|${card})`,
    `\\b(?:limited|restricted)\\s+to\\b${near}\\b${holders}\\s+of\\s+${town}`,
    `(?<!\\bno\\s)${town}${near}\\b${card}(?:\\s+(?:is|are))?\\s+required\\b`,
    `\\b(?:requires?|must\\s+(?:have|be|hold|present))\\b${near}${town}${near}\\b(?:${holders}|${card})`,
  ].some((pattern) => new RegExp(pattern, "i").test(listing));
}

type Slot = Pick<SourceObservation, "title" | "date" | "endDate" | "location"> & { status?: string };

/**
 * Some feeds publish each sign-up slot of one program as its own event (four
 * 15-minute "Paw Buddies" turns). Groups back-to-back events that share a
 * title, place, and day, each group in time order.
 */
export function slotRuns<T extends Slot>(events: T[]): T[][] {
  const runs: T[][] = [];
  const latest = new Map<string, T[]>();
  for (const event of [...events].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    const key = JSON.stringify([
      easternDateKey(event.date),
      canonicalIdentityText(event.title),
      canonicalIdentityText(event.location),
      event.status,
    ]);
    const run = latest.get(key);
    const previousEnd = run?.at(-1)?.endDate;
    if (run && event.endDate && previousEnd?.getTime() === event.date.getTime()) {
      run.push(event);
    } else {
      const started = [event];
      runs.push(started);
      latest.set(key, started);
    }
  }
  return runs;
}

/** One event per run of slots, keeping the first slot's identity and the feed's order. */
export function collapseConsecutiveSlots(events: SourceObservation[]): SourceObservation[] {
  const merged = new Map(slotRuns(events).map((run) =>
    [run[0], run.length > 1 ? { ...run[0], endDate: run.at(-1)!.endDate } : run[0]]));
  return events.flatMap((event) => merged.get(event) ?? []);
}
