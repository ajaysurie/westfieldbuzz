import { describe, expect, it, vi } from "vitest";
import {
  instagramCdnUrl,
  instagramImagePath,
  MAX_IMAGE_BYTES,
  sniffImageType,
  storeInstagramImage,
  type ImageStore,
} from "../instagram-images";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const WEBP = new TextEncoder().encode("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ");
const CDN = "https://scontent-iad3-1.cdninstagram.com/v/t51.2885-15/123_n.jpg?stp=dst-jpg&oe=6750A1B2";

function memoryStore(existing: Record<string, string> = {}) {
  const saved: Array<{ path: string; bytes: Uint8Array; type: string }> = [];
  const store: ImageStore = {
    find: vi.fn(async (path: string) => existing[path] ?? null),
    save: vi.fn(async (path: string, bytes: Uint8Array, type: string) => {
      saved.push({ path, bytes, type });
      return `https://storage.example/${path}`;
    }),
  };
  return { store, saved };
}

function imageResponse(bytes: Uint8Array, headers: Record<string, string> = {}) {
  const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Response(body, { status: 200, headers: { "content-type": "image/jpeg", ...headers } });
}

describe("instagramCdnUrl", () => {
  it("accepts https links on Instagram and Facebook image CDNs", () => {
    expect(instagramCdnUrl(CDN)?.hostname).toBe("scontent-iad3-1.cdninstagram.com");
    expect(instagramCdnUrl("https://instagram.fewr1-5.fna.fbcdn.net/v/t51/abc.jpg")).not.toBeNull();
  });

  it("rejects other hosts, look-alikes, plain http, credentials, and odd ports", () => {
    for (const bad of [
      "https://www.instagram.com/p/ABC123/",
      "https://evil.com/cdninstagram.com/x.jpg",
      "https://cdninstagram.com.evil.com/x.jpg",
      "https://notcdninstagram.com/x.jpg",
      "http://scontent.cdninstagram.com/x.jpg",
      "https://user:pw@scontent.cdninstagram.com/x.jpg",
      "https://scontent.cdninstagram.com:8443/x.jpg",
      "not a url",
    ]) {
      expect(instagramCdnUrl(bad), bad).toBeNull();
    }
  });
});

describe("sniffImageType", () => {
  it("reads the type from the file's own bytes", () => {
    expect(sniffImageType(JPEG)).toBe("image/jpeg");
    expect(sniffImageType(PNG)).toBe("image/png");
    expect(sniffImageType(WEBP)).toBe("image/webp");
    expect(sniffImageType(new TextEncoder().encode("<!doctype html>"))).toBeNull();
    expect(sniffImageType(new Uint8Array())).toBeNull();
  });
});

describe("storeInstagramImage", () => {
  it("downloads and saves a new post's image under its shortcode", async () => {
    const { store, saved } = memoryStore();
    const fetchImpl = vi.fn(async () => imageResponse(JPEG));
    const result = await storeInstagramImage({ shortcode: "ABC123", imageUrl: CDN, store, fetchImpl });

    expect(result).toEqual({ status: "stored", url: "https://storage.example/event-images/instagram/ABC123" });
    expect(saved).toEqual([{ path: instagramImagePath("ABC123"), bytes: JPEG, type: "image/jpeg" }]);
  });

  it("reuses a stored copy without downloading again", async () => {
    const { store } = memoryStore({ [instagramImagePath("ABC123")]: "https://storage.example/existing" });
    const fetchImpl = vi.fn();
    const result = await storeInstagramImage({ shortcode: "ABC123", imageUrl: CDN, store, fetchImpl });

    expect(result).toEqual({ status: "reused", url: "https://storage.example/existing" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(store.save).not.toHaveBeenCalled();
  });

  it("saves the type the bytes show, not the type the server claims", async () => {
    const { store, saved } = memoryStore();
    await storeInstagramImage({
      shortcode: "P1", imageUrl: CDN, store, fetchImpl: vi.fn(async () => imageResponse(PNG)),
    });
    expect(saved[0]!.type).toBe("image/png");
  });

  it("refuses links that are not Instagram CDN images, without fetching", async () => {
    const { store } = memoryStore();
    const fetchImpl = vi.fn();
    const result = await storeInstagramImage({
      shortcode: "X", imageUrl: "https://www.instagram.com/p/X/", store, fetchImpl,
    });
    expect(result).toEqual({ status: "failed", reason: "image_url is not an https Instagram CDN link" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("refuses responses that are not images", async () => {
    const { store } = memoryStore();
    const result = await storeInstagramImage({
      shortcode: "X", imageUrl: CDN, store,
      fetchImpl: vi.fn(async () => new Response("<html>login</html>", { status: 200, headers: { "content-type": "image/jpeg" } })),
    });
    expect(result).toMatchObject({ status: "failed", reason: expect.stringContaining("did not return a JPEG, PNG, or WebP") });
    expect(store.save).not.toHaveBeenCalled();
  });

  it("refuses images over the size limit, declared or streamed", async () => {
    const { store } = memoryStore();
    const declared = await storeInstagramImage({
      shortcode: "X", imageUrl: CDN, store,
      fetchImpl: vi.fn(async () => imageResponse(JPEG, { "content-length": String(MAX_IMAGE_BYTES + 1) })),
    });
    expect(declared).toMatchObject({ status: "failed", reason: expect.stringContaining("larger than") });

    const big = new Uint8Array(MAX_IMAGE_BYTES + 1);
    big.set(JPEG);
    const streamed = await storeInstagramImage({
      shortcode: "X", imageUrl: CDN, store,
      fetchImpl: vi.fn(async () => new Response(new ReadableStream({
        start(controller) { controller.enqueue(big); controller.close(); },
      }), { status: 200 })),
    });
    expect(streamed).toMatchObject({ status: "failed", reason: expect.stringContaining("larger than") });
    expect(store.save).not.toHaveBeenCalled();
  });

  it("follows a redirect to another CDN host but not off the CDN", async () => {
    const { store } = memoryStore();
    const onCdn = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://scontent.cdninstagram.com/other.jpg" } }))
      .mockResolvedValueOnce(imageResponse(JPEG));
    expect(await storeInstagramImage({ shortcode: "R1", imageUrl: CDN, store, fetchImpl: onCdn }))
      .toMatchObject({ status: "stored" });

    const offCdn = vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest" } }));
    expect(await storeInstagramImage({ shortcode: "R2", imageUrl: CDN, store, fetchImpl: offCdn }))
      .toEqual({ status: "failed", reason: "image redirected away from Instagram's CDN" });
    expect(offCdn).toHaveBeenCalledTimes(1);
  });

  it("reports HTTP errors, network errors, and storage errors instead of throwing", async () => {
    const { store } = memoryStore();
    expect(await storeInstagramImage({
      shortcode: "E1", imageUrl: CDN, store, fetchImpl: vi.fn(async () => new Response("", { status: 403 })),
    })).toEqual({ status: "failed", reason: "image request failed with HTTP 403" });

    expect(await storeInstagramImage({
      shortcode: "E2", imageUrl: CDN, store, fetchImpl: vi.fn(async () => { throw new Error("socket hang up"); }),
    })).toEqual({ status: "failed", reason: "socket hang up" });

    const broken: ImageStore = { find: vi.fn(async () => { throw new Error("bucket not found"); }), save: vi.fn() };
    expect(await storeInstagramImage({ shortcode: "E3", imageUrl: CDN, store: broken, fetchImpl: vi.fn() }))
      .toEqual({ status: "failed", reason: "bucket not found" });
  });
});
