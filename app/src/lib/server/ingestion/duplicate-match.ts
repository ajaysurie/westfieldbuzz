import { easternDateKey } from "../../events/weekend";
import type { EventFacts } from "../../events/types";
import { canonicalIdentityText } from "./identity";
import { resolveLocalTown } from "./location-guard";
import { EVENT_SOURCES } from "./source-registry";
import type { EventSourcePolicy } from "./types";

/**
 * Matching for the same real-world event described two different ways.
 *
 * `eventIdentityFingerprint` needs the title, minute, venue, and town to agree
 * exactly, which two publishers rarely manage. These rules accept the
 * differences seen in practice: a shared event page, or the same title on the
 * same day in the same place.
 */

type Listing = Pick<EventFacts<Date>, "title" | "date" | "location" | "town" | "sourceUrl">;

const TRACKING_PARAM = /^(?:utm_\w+|fbclid|gclid)$/i;

/** One spelling per page: no scheme, `www.`, tracking parameters, or trailing slash. */
export function canonicalSourceUrl(value: string): string | null {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  for (const name of [...url.searchParams.keys()]) {
    if (TRACKING_PARAM.test(name)) url.searchParams.delete(name);
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  return `${host}${url.pathname.replace(/\/+$/, "")}${url.search}${url.hash}`;
}

const SOURCE_PAGES = new Set(
  EVENT_SOURCES.flatMap((source) => [source.url, source.publicUrl ?? ""])
    .map(canonicalSourceUrl)
);

const LISTING_PATH =
  /^[^/?#]+(?:\/|$)(?:.*\/)?(?:|events?|events?-calendar|upcoming-events|calendar(?:\.aspx)?|schedule|shows|concerts|performances|programs|whats-on|home)$/i;

/**
 * The canonical URL when it identifies one event. Homepages, calendars, and
 * Instagram posts (often a whole week's lineup) describe many events, so a
 * shared link to one of those says nothing about two events being the same.
 */
export function eventPageUrl(value: string): string | null {
  const canonical = canonicalSourceUrl(value);
  if (!canonical || SOURCE_PAGES.has(canonical)) return null;
  if (LISTING_PATH.test(canonical) || canonical.startsWith("instagram.com/")) return null;
  return canonical;
}

export function canonicalEventTitle(title: string): string {
  return canonicalIdentityText(
    title.normalize("NFKC").replace(/['’]/g, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ")
  );
}

function canonicalPlace(value: string): string {
  return canonicalIdentityText(value.replace(/[^\p{L}\p{N}]+/gu, " "));
}

/** Names every library and hall uses, which cannot tell two towns apart. */
const GENERIC_ROOM =
  /^(?:the )?(?:(?:community|childrens?|children s|meeting|program|activity|conference|reading|teen|story|storytime|multipurpose|multi purpose|main|large|small|lower level|upper level) )*(?:rooms?|auditorium|gym|gymnasium|library|theater|theatre|stage|lobby|lawn|us|nj)$/;

function compatiblePlace(a: Listing, b: Listing): boolean {
  const townOf = (event: Listing) =>
    canonicalPlace(resolveLocalTown(event.location) ?? event.town);
  if (townOf(a) && townOf(a) === townOf(b)) return true;
  const [shorter, longer] = [canonicalPlace(a.location), canonicalPlace(b.location)]
    .sort((left, right) => left.length - right.length);
  return Boolean(shorter) && !GENERIC_ROOM.test(shorter) && ` ${longer} `.includes(` ${shorter} `);
}

export function isSameListing(a: Listing, b: Listing): boolean {
  if (easternDateKey(a.date) !== easternDateKey(b.date)) return false;
  const page = eventPageUrl(a.sourceUrl);
  if (page && page === eventPageUrl(b.sourceUrl)) return true;
  const title = canonicalEventTitle(a.title);
  return Boolean(title) && title === canonicalEventTitle(b.title) && compatiblePlace(a, b);
}

/**
 * Whether a model wrote this source's records. A model may cite a different
 * page for the same event tomorrow, so its event IDs are not stable. A
 * structured feed's IDs are: two of its records with one title on one day are
 * two showings, not a duplicate.
 */
export function isModelBacked(source: Pick<EventSourcePolicy, "type">): boolean {
  return source.type === "llm-search"
    || source.type === "llm-extract"
    || source.type === "instagram-profile";
}
