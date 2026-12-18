import type { SearchableEvent } from "@/lib/search/event-retrieval";

/**
 * Whether a listing confirms it is free, or indoors. The answer is yes only
 * when the stored field says so, or the listing's own words do and nothing in
 * it disagrees. Ingestion does not fill the stored fields today, so the words
 * carry most of the weight. Anything unclear is unconfirmed: a page that says
 * "free" must never send someone to a ticket window.
 */

type FreeFacts = Pick<SearchableEvent, "title" | "description" | "isFree" | "costAmount" | "factEvidence">;
type IndoorFacts = Pick<SearchableEvent, "title" | "description" | "location" | "status" | "environment" | "factEvidence">;

const EVENT_NOUN = "(?:event|concert|show|performance|screening|movie|workshop|class|program|lecture|talk|festival|celebration|open house|storytime)";

/** Statements that going costs nothing. "Free popcorn" and "feel free" are not among them. */
const STATES_FREE = [
  /\bfree (?:and|&) open to (?:the public|all|everyone)\b/i,
  /\b(?:admission|entry|event|program|concert|performance|show|class|workshop) is (?:always )?free\b(?! (?:for|to|with|if|when)\b)/i,
  /\bfree (?:admission|entry)\b(?! (?:for|to|with|if|when)\b)/i,
  /\b(?:admission|tickets?|cost|price|entry|cover|fee)\s*[:–-]\s*free\b(?! (?:for|to|with|if|when)\b)/i,
  /\bfree to attend\b/i,
  /\bno (?:cover|admission fee|cost to attend|charge to attend)\b/i,
  new RegExp(String.raw`\b(?:a|an|this) free,? (?:(?:community|public|family|outdoor|indoor|live) )*${EVENT_NOUN}\b`, "i"),
  new RegExp(String.raw`(?:^|[.!|•] |\b[AP]M )free ${EVENT_NOUN}\b(?! (?:parking|tickets? with))`, "i"),
];

const STATES_PRICE = /\$\s?(?!0(?:\.00)?\b)\d|\b(?:purchase (?:your |a )?tickets?|tickets? (?:go )?on sale|per (?:person|child|family|couple)|not (?:a )?free|no free (?:admission|entry))\b/i;

export function isConfirmedFree(event: FreeFacts): boolean {
  if (event.isFree === false || (event.costAmount ?? 0) > 0) return false;
  if (event.factEvidence.cost === "unknown") return false;
  const text = `${event.title} | ${event.description}`;
  if (STATES_PRICE.test(text)) return false;
  return event.isFree === true || STATES_FREE.some((pattern) => pattern.test(text));
}

/** A room or theater named in the location, not just a building that has one. */
const NAMES_INDOOR_SPACE = /\b(?:room|auditorium|gymnasium|playhouse|theat(?:er|re)|ucpac main stage|hamilton stage)\b/i;

const SUGGESTS_OUTDOORS = /\b(?:outdoors?|open[- ]air|lawn|patio|courtyard|amphitheat(?:er|re)|parking lot|rain or shine|rain date|weather permitting|(?:held|meet|gather|join us) outside)\b/i;

const NOT_IN_PERSON = /\b(?:online|virtual|zoom)\b/i;

export function isConfirmedIndoor(event: IndoorFacts): boolean {
  if (event.environment === "outdoor" || event.status === "weather-dependent") return false;
  if (event.factEvidence.environment === "unknown") return false;
  const heading = `${event.title} | ${event.location}`;
  if (SUGGESTS_OUTDOORS.test(`${heading} | ${event.description}`) || NOT_IN_PERSON.test(heading)) return false;
  return event.environment === "indoor" || NAMES_INDOOR_SPACE.test(event.location);
}
