import type { SearchResultItem } from "@/lib/search/search-contract";

/**
 * Check the one-or-two-sentence answer that opens a search response.
 *
 * The narrative NARRATES, it never KNOWS: every event it mentions must be
 * cited by id from the matched results. A sentence about an event outside the list
 * cannot survive validation, so the worst hallucination degrades to no
 * narrative, never to an invented event. Absence is always safe: the UI
 * falls back to cards alone.
 */

export interface NarrativeSegment {
  /** Plain text, or the linked title of the cited event. */
  text: string;
  /** Present when this segment is a citation of a result event. */
  eventId?: string;
}

export function validateNarrative(
  payload: unknown,
  results: SearchResultItem[]
): NarrativeSegment[] | null {
  const items = (payload as { segments?: unknown })?.segments;
  if (!Array.isArray(items) || items.length === 0) return null;
  const knownIds = new Set(results.map((item) => item.event.id));
  const segments: NarrativeSegment[] = [];
  let citations = 0;
  let textLength = 0;
  for (const raw of items.slice(0, 24)) {
    if (!raw || typeof raw !== "object") return null;
    const item = raw as Record<string, unknown>;
    if (typeof item.text !== "string" || !item.text) return null;
    textLength += item.text.length;
    if (item.eventId != null) {
      if (typeof item.eventId !== "string" || !knownIds.has(item.eventId)) {
        // A citation of an event we did not supply means the model drifted;
        // discard the whole narrative rather than trust the rest of it.
        return null;
      }
      citations += 1;
      segments.push({ text: item.text, eventId: item.eventId });
    } else {
      segments.push({ text: item.text });
    }
  }
  if (citations === 0 || textLength > 600) return null;
  return segments;
}
