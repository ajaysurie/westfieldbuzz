/**
 * Read-time cleanup for text scraped from source calendars. Applied where
 * Firestore documents become events, so existing records render cleanly and
 * ingestion identity (built from the raw title and venue) is untouched.
 */

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  iexcl: "¡",
  iquest: "¿",
};

/** Accented letters are named letter-then-accent: "&eacute;" is é, "&Ntilde;" is Ñ. */
const COMBINING_ACCENTS: Record<string, string> = {
  grave: "\u0300",
  acute: "\u0301",
  circ: "\u0302",
  tilde: "\u0303",
  uml: "\u0308",
  ring: "\u030a",
  cedil: "\u0327",
};

function accentedLetter(entity: string): string | null {
  const accent = COMBINING_ACCENTS[entity.slice(1)];
  return accent ? (entity[0] + accent).normalize("NFC") : null;
}

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const code = entity[1]?.toLowerCase() === "x"
        ? parseInt(entity.slice(2), 16)
        : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? accentedLetter(entity) ?? match;
  });
}

const ONLY_URLS = /^(?:https?:\/\/\S+\s*)+$/i;

export function cleanDescription(value: string | null | undefined): string {
  if (!value) return "";
  const text = decodeEntities(
    value
      // Some feeds double-escape newlines, leaving a literal backslash-n.
      .replace(/\\[nrt]/g, " ")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<\/?[a-z][^>]*>/gi, " "),
  )
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    // Feed excerpts end in "[…]"; a plain ellipsis reads as the same cut.
    .replace(/\s*\[(?:…|\.\.\.)\]$/, "…");
  return ONLY_URLS.test(text) ? "" : text;
}

export function cleanLocation(value: string | null | undefined): string {
  if (!value) return "";
  return decodeEntities(value)
    .replace(/^[\s\-–—•·,;:|]+/, "")
    .replace(/[\s\-–—,;:|]+$/, "")
    .replace(/\s+/g, " ")
    .replace(/ ,/g, ",")
    .trim();
}

/** Shorten text to at most `max` characters at a word boundary, with an ellipsis. */
export function clipAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.\-–—]+$/, "")}…`;
}

/** The town suffix to show after a venue, or "" when the venue already names it. */
export function townSuffix(location: string, town: string | null | undefined): string {
  const trimmedTown = town?.trim() ?? "";
  if (!trimmedTown) return "";
  const pattern = new RegExp(`\\b${trimmedTown.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
  return pattern.test(location) ? "" : trimmedTown;
}

const KEEP_UPPER = new Set([
  "NJ", "NY", "USA", "YMCA", "YWCA", "UCPAC", "UCNJ", "DJ", "TV", "AM", "PM",
  "II", "III", "IV", "LGBTQ", "LGBTQ+", "STEM", "STEAM", "ESL", "CPR", "PTA", "PTO", "BYOB",
]);
const KEEP_LOWER = new Set([
  "a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "nor", "of", "on", "or", "the", "to", "vs", "w/", "with",
]);

function titleCaseWord(word: string, first: boolean): string {
  const bare = word.replace(/[^A-Za-z+]/g, "");
  if (KEEP_UPPER.has(bare.toUpperCase())) return word.toUpperCase();
  const lower = word.toLowerCase();
  if (!first && KEEP_LOWER.has(lower)) return lower;
  // Capitalize the first letter of each alphabetic run after punctuation that
  // starts a new word ("...i'm" stays "...I'm", "rock-n-roll" → "Rock-N-Roll").
  // A letter after a digit continues the word: "35mm", "1970s", "4th".
  return lower.replace(/(^|[^a-z0-9'’])([a-z])/g, (_m, before: string, letter: string) => before + letter.toUpperCase());
}

/** Convert shouted ALL-CAPS titles to title case; leave mixed-case titles alone. */
export function cleanTitle(value: string | null | undefined): string {
  if (!value) return "";
  const title = decodeEntities(value).replace(/\s+/g, " ").trim();
  const letters = title.replace(/[^A-Za-z]/g, "");
  const upper = letters.replace(/[^A-Z]/g, "").length;
  if (letters.length < 8 || upper / letters.length < 0.8) return title;
  const words = title.split(" ");
  // A word after a dash or colon starts a subtitle, so it is capitalized too.
  return words
    .map((word, index) => titleCaseWord(word, index === 0 || /^[-\u2013\u2014]$|:$/.test(words[index - 1]!)))
    .join(" ");
}

/**
 * "6:00 PM–8:00 PM"; just "6:00 PM" when the end is missing or equal; "All
 * day" for the explicit midnight-to-11:59 PM span sources use for undated
 * times. A midnight start with no end is how sources publish a date with no
 * time, so it reads "Time TBA" rather than a midnight start.
 */
export function formatTimeRange(start: string, end: string): string {
  if (!start) return "";
  if (start === "12:00 AM" && end === "11:59 PM") return "All day";
  if (start === "12:00 AM" && (!end || end === start)) return "Time TBA";
  return end && end !== start ? `${start}–${end}` : start;
}
