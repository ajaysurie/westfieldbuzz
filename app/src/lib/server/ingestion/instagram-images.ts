import { randomUUID } from "node:crypto";
import { getAdminBucket } from "../firebase-admin";

/**
 * Copies Instagram post images into our own storage when Muse pushes them.
 *
 * Instagram's CDN links are signed and expire within days, and Instagram blocks
 * them from loading on other sites, so the site can never point at them
 * directly. Each post's image is saved once under a path derived from its
 * shortcode; later pushes of the same post reuse the stored copy without
 * downloading again.
 */

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 2;
const CDN_HOST_SUFFIXES = ["cdninstagram.com", "fbcdn.net"];

export interface ImageStore {
  /** Public URL of an already stored image at `path`, or null. */
  find(path: string): Promise<string | null>;
  /** Store bytes at `path` and return their public URL. */
  save(path: string, bytes: Uint8Array, contentType: ImageType): Promise<string>;
}

export type ImageType = "image/jpeg" | "image/png" | "image/webp";

export type StoredImageResult =
  | { status: "stored" | "reused"; url: string }
  | { status: "failed"; reason: string };

/** The URL as an Instagram image CDN link (https, no credentials), or null. */
export function instagramCdnUrl(value: string): URL | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  return CDN_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`)) ? url : null;
}

/** The image type from the file's first bytes, ignoring what the server claims. */
export function sniffImageType(bytes: Uint8Array): ImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) {
    return "image/png";
  }
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

async function readCapped(response: Response): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) {
    throw new Error(`image is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB`);
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_IMAGE_BYTES) {
      await reader.cancel();
      throw new Error(`image is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Downloads an Instagram CDN image, following redirects only to other CDN hosts. */
async function downloadImage(start: URL, fetchImpl: typeof fetch): Promise<{ bytes: Uint8Array; type: ImageType }> {
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  let url = start;
  for (let hop = 0; ; hop += 1) {
    const response = await fetchImpl(url, {
      redirect: "manual",
      signal,
      headers: { "user-agent": "WestfieldBuzz/1.0 (+https://www.westfieldbuzz.com)", accept: "image/*" },
    });
    if (response.status >= 300 && response.status < 400) {
      const next = instagramCdnUrl(new URL(response.headers.get("location") ?? "", url).toString());
      if (!next || hop >= MAX_REDIRECTS) throw new Error("image redirected away from Instagram's CDN");
      url = next;
      continue;
    }
    if (!response.ok) throw new Error(`image request failed with HTTP ${response.status}`);
    const bytes = await readCapped(response);
    const type = sniffImageType(bytes);
    if (!type) throw new Error("image_url did not return a JPEG, PNG, or WebP image");
    return { bytes, type };
  }
}

export function instagramImagePath(shortcode: string): string {
  return `event-images/instagram/${shortcode}`;
}

/**
 * The stored copy of one post's image: reused if already saved, otherwise
 * downloaded and saved. Never throws; failures come back as a reason.
 */
export async function storeInstagramImage(input: {
  shortcode: string;
  imageUrl: string;
  store: ImageStore;
  fetchImpl?: typeof fetch;
}): Promise<StoredImageResult> {
  const path = instagramImagePath(input.shortcode);
  try {
    const existing = await input.store.find(path);
    if (existing) return { status: "reused", url: existing };
    const url = instagramCdnUrl(input.imageUrl);
    if (!url) return { status: "failed", reason: "image_url is not an https Instagram CDN link" };
    const { bytes, type } = await downloadImage(url, input.fetchImpl ?? fetch);
    return { status: "stored", url: await input.store.save(path, bytes, type) };
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError"
      ? "image download timed out"
      : error instanceof Error ? error.message : String(error);
    return { status: "failed", reason };
  }
}

/**
 * Firebase Storage, served through download-token URLs so files stay private
 * to everything except their own link (no public bucket, no client rules).
 */
export function createFirebaseImageStore(): ImageStore {
  const bucket = getAdminBucket();
  const urlFor = (path: string, token: string) =>
    `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
  return {
    async find(path) {
      const file = bucket.file(path);
      const [exists] = await file.exists();
      if (!exists) return null;
      const [metadata] = await file.getMetadata();
      const token = String(metadata.metadata?.firebaseStorageDownloadTokens ?? "").split(",")[0]?.trim();
      return token ? urlFor(path, token) : null;
    },
    async save(path, bytes, contentType) {
      const token = randomUUID();
      await bucket.file(path).save(Buffer.from(bytes), {
        resumable: false,
        contentType,
        metadata: {
          cacheControl: "public, max-age=31536000",
          metadata: { firebaseStorageDownloadTokens: token },
        },
      });
      return urlFor(path, token);
    },
  };
}
