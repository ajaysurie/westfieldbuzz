/** Venue share kits as the admin API returns them. */
export interface VenueKit {
  venue: { id: string; name: string; town: string; website: string | null };
  contact: { status: "on-file"; instagram?: string; email?: string } | { status: "missing" };
  /** Always this value: the app cannot approve or send a kit. */
  approval: "needs-approval";
  eventCount: number;
  /** The events named in the posts, soonest first. */
  events: Array<{ id: string; title: string; when: string }>;
  /** For a bio or story link, where a caption link would not be tappable. */
  shareUrl: string;
  instagramText: string;
  facebookText: string;
  note: { subject: string; body: string };
}

export interface VenueKitBatch {
  generatedAt: string;
  windowDays: number;
  kits: VenueKit[];
  /** Events whose listing does not name a venue clearly enough to write to. */
  unmatched: Array<{ id: string; title: string; location: string }>;
}
