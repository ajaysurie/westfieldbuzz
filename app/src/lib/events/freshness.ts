/** Release One's hard freshness ceiling for public projections. */
export const MAX_PUBLIC_VERIFICATION_AGE_HOURS = 36;

/** The source id of events an admin types in at /admin/events. */
export const MANUAL_SOURCE_ID = "manual-admin";
/** The source id of events Muse adds from emails and websites. */
export const AGENT_WEB_SOURCE_ID = "muse-agent-web";

/**
 * Whether something re-reads this source on a schedule. Events from a re-read
 * source are hidden once it stops confirming them. Events added once, by a
 * person or from an email, have nothing to confirm them again, so they stay
 * listed until they are over or someone takes them down.
 */
export function isRecheckedSource(sourceId: unknown): boolean {
  return sourceId !== MANUAL_SOURCE_ID && sourceId !== AGENT_WEB_SOURCE_ID;
}

/** Whether an event was confirmed recently enough to show, or never needs confirming again. */
export function isWithinVerificationAge(
  event: { sourceId?: unknown; lastVerifiedAt: Date | string | null | undefined },
  now = new Date(),
): boolean {
  if (!isRecheckedSource(event.sourceId)) return true;
  if (!event.lastVerifiedAt) return false;
  const date = new Date(event.lastVerifiedAt);
  return Number.isFinite(date.getTime())
    && date.getTime() >= now.getTime() - MAX_PUBLIC_VERIFICATION_AGE_HOURS * 60 * 60 * 1000;
}
