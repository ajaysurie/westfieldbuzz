import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ adminOperator: vi.fn(), buildVenueKits: vi.fn() }));
vi.mock("@/lib/server/admin-operator", () => ({ adminOperator: mocks.adminOperator }));
vi.mock("@/lib/server/outreach/venue-kits", () => ({ buildVenueKits: mocks.buildVenueKits }));

import * as route from "./route";

const request = () => new Request("https://www.westfieldbuzz.com/api/admin/venue-kits");
const batch = { generatedAt: "2026-12-18T14:00:00.000Z", windowDays: 14, kits: [], unmatched: [] };

describe("/api/admin/venue-kits", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.adminOperator.mockResolvedValue({ uid: "u", email: "admin@example.com" });
    mocks.buildVenueKits.mockResolvedValue(batch);
  });

  it("returns the drafts to an admin, uncached", async () => {
    const response = await route.GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true, ...batch });
  });

  it("refuses everyone else before reading anything", async () => {
    mocks.adminOperator.mockResolvedValue(null);
    expect((await route.GET(request())).status).toBe(403);
    expect(mocks.buildVenueKits).not.toHaveBeenCalled();
  });

  it("hides the cause when the drafts can't load", async () => {
    mocks.buildVenueKits.mockRejectedValue(new Error("firestore down"));
    const response = await route.GET(request());
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("firestore down");
  });

  it("accepts no request that could send or approve a kit", () => {
    expect(["POST", "PUT", "PATCH", "DELETE"].filter((method) => method in route)).toEqual([]);
  });
});
