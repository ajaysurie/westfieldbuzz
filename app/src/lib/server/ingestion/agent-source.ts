import { AGENT_WEB_SOURCE_ID } from "@/lib/events/freshness";
import { easternDateKey } from "@/lib/events/weekend";
import { canonicalIdentityText } from "./identity";
import type { EventSourcePolicy } from "./types";

const INSTAGRAM_POLICY: EventSourcePolicy = {
  id: "muse-agent-instagram",
  name: "Muse agent Instagram push",
  type: "agent-push",
  url: "https://www.instagram.com",
  town: "Westfield",
  timezone: "America/New_York",
  autoApprove: true,
  missingGraceRuns: 3,
  group: "nearby-venues",
  allowedHosts: ["instagram.com"],
  expectedContentTypes: [],
  timeoutMs: 0,
  maxResponseBytes: 0,
  freshnessThresholdHours: 168,
};

/**
 * The two kinds of agent push. They are separate pipeline sources because a
 * push means different things: each Instagram push is the whole current list,
 * so a missing event has gone away, while a web or email push adds to what is
 * there and says nothing about events it leaves out.
 */
export const AGENT_PUSHES = {
  instagram: { policy: INSTAGRAM_POLICY, complete: true },
  web: {
    policy: {
      ...INSTAGRAM_POLICY,
      id: AGENT_WEB_SOURCE_ID,
      name: "Muse agent web and email push",
      url: "https://www.westfieldbuzz.com",
      allowedHosts: [],
    },
    complete: false,
  },
} as const satisfies Record<string, { policy: EventSourcePolicy; complete: boolean }>;

/** Where a pushed event came from, and how to name it so a re-push finds the same event. */
export type AgentSource =
  | { kind: "instagram"; sourceUrl: string; shortcode: string; eventKey: (title: string, date: Date) => string }
  | { kind: "web"; sourceUrl: string; eventKey: (title: string, date: Date) => string };

function present(value: unknown): boolean {
  return value !== undefined && value !== null && value !== "";
}

function text(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= maxLength ? trimmed : null;
}

function slug(value: string): string {
  return canonicalIdentityText(value)
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
}

function httpsUrl(value: string): URL | null {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password ? url : null;
}

const OTHER_SOURCE_HINT = "For any other source, leave out instagram_handle and post_url and send source_name or source_url";

function instagramSource(event: Record<string, unknown>): AgentSource | { drop: string } {
  const handle = text(event.instagram_handle, 50);
  if (!handle || !/^[a-z0-9._]+$/i.test(handle)) {
    return { drop: `instagram_handle is missing or malformed. ${OTHER_SOURCE_HINT}` };
  }
  const postUrl = text(event.post_url, 500);
  const shortcode = postUrl
    && /^https:\/\/(?:www\.)?instagram\.com\/(?:p|reels?)\/([A-Za-z0-9_-]+)\/?/.exec(postUrl)?.[1];
  if (!postUrl || !shortcode) {
    return { drop: `post_url is not an Instagram post/reel URL. ${OTHER_SOURCE_HINT}` };
  }
  return {
    kind: "instagram",
    sourceUrl: postUrl,
    shortcode,
    eventKey: (_title, date) => `ig:${handle.toLowerCase()}:${shortcode}#${date.toISOString().slice(0, 10)}`,
  };
}

function webSource(event: Record<string, unknown>): AgentSource | { drop: string } {
  let url: URL | null = null;
  if (present(event.source_url)) {
    const raw = text(event.source_url, 2000);
    url = raw ? httpsUrl(raw) : null;
    if (!url) return { drop: "source_url is not an https URL" };
  }
  for (const field of ["source_id", "source_name", "external_id"] as const) {
    if (present(event[field]) && !text(event[field], 200)) {
      return { drop: `${field} must be text of at most 200 characters` };
    }
  }
  const source = slug(
    text(event.source_id, 200) ?? text(event.source_name, 200) ?? url?.hostname.replace(/^www\./, "") ?? "",
  );
  if (!source) {
    return { drop: "no source: send source_name, source_url, or source_id (or instagram_handle and post_url for an Instagram post)" };
  }
  const externalId = text(event.external_id, 200);
  return {
    kind: "web",
    sourceUrl: url?.href ?? "",
    eventKey: (title, date) => externalId
      ? `web:${source}:id:${externalId}`
      : `web:${source}:title:${canonicalIdentityText(title)}#${easternDateKey(date)}`,
  };
}

/** Either Instagram field selects the Instagram rules, as before generic sources existed. */
export function parseAgentSource(event: Record<string, unknown>): AgentSource | { drop: string } {
  return present(event.instagram_handle) || present(event.post_url) ? instagramSource(event) : webSource(event);
}
