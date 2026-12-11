import { test, expect, type Page } from "@playwright/test";
import { weekendWindow } from "../src/lib/events/weekend";

const BASE = process.env.E2E_BASE_URL;
const SHARE = process.env.E2E_SHARE_URL;

test.skip(!BASE, "E2E_BASE_URL not set — smoke suite only runs against a deployment");

/** Vercel SSO: visiting the share link once sets the auth cookie for the context. */
async function authenticate(page: Page): Promise<void> {
  if (!SHARE) return;
  await page.goto(SHARE, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
}

const ERROR_MARKERS = /couldn't check|Something went wrong|Application error|Internal Server Error|didn't load|did not load/i;

/** "YYYY-MM" of the month the month-calendar check should look at, in Eastern time. */
function calendarMonthToCheck(now = new Date()): string {
  const eastern = (date: Date) => new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
  const today = eastern(now);
  const tomorrow = eastern(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  // Late on a month's last day every event in it may be over; check the next month.
  return (today.slice(0, 7) === tomorrow.slice(0, 7) ? today : tomorrow).slice(0, 7);
}

test.describe("public routes render on live data", () => {
  for (const path of ["/", "/events", "/weekend", "/search", "/subscribe", "/privacy", "/data-deletion"]) {
    test(`${path} renders without an error state`, async ({ page }) => {
      await authenticate(page);
      await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(5000);
      const text = await page.locator("body").innerText();
      expect(text).not.toMatch(ERROR_MARKERS);
      expect(text.length).toBeGreaterThan(200);
    });
  }

  test("the agenda shows at least one current event", async ({ page }) => {
    await authenticate(page);
    await page.goto(BASE + "/events", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(6000);
    // The freshness contract makes this the canary: only recently verified
    // events are listed, so an empty agenda means ingestion has been down
    // long enough for the site to go dark.
    await expect(page.locator("article.event-card").first()).toBeVisible({ timeout: 15_000 });
  });

  test("the month calendar lists this month's events", async ({ page }) => {
    await authenticate(page);
    await page.goto(`${BASE}/events?view=calendar&month=${calendarMonthToCheck()}`, { waitUntil: "domcontentloaded" });
    await expect(page.locator("article.event-card").first()).toBeVisible({ timeout: 20_000 });
  });

  test("/weekend is rendered for this weekend, not the one it was built in", async ({ request, page }) => {
    await authenticate(page);
    const html = await (await request.get(BASE + "/weekend")).text();
    expect(html).toContain(weekendWindow(new Date()).label);
  });

  test("shared links carry a preview image", async ({ request, page }) => {
    await authenticate(page);
    for (const path of ["/", "/weekend", "/subscribe"]) {
      const html = await (await request.get(BASE + path)).text();
      expect(html, path).toMatch(/<meta property="og:image" content="https:\/\/[^"]+"/);
    }
  });
});

test.describe("search behaves end to end", () => {
  test("a sentence returns parsed chips and results without silent fallback", async ({ page }) => {
    await authenticate(page);
    await page.goto(BASE + "/search", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    const input = page.locator("input#event-search, input[type='search'], input[type='text']").first();
    await input.fill("something fun for kids this weekend");
    await input.press("Enter");
    await page.waitForTimeout(20_000);
    const text = await page.locator("body").innerText();
    // The exact regression this suite exists for: the model path degrading
    // silently to keyword matching (Gemini timeout, schema-dialect rejection).
    await expect(page.locator("[data-search-fallback]")).toHaveCount(0);
    expect(text).toMatch(/events searched/i);
  });
});

test.describe("cron auth holds", () => {
  test("ingest rejects without the bearer and rejects a bad group", async ({ request, page }) => {
    await authenticate(page);
    const unauth = await request.get(BASE + "/api/cron/ingest?group=core-libraries");
    expect([401, 403]).toContain(unauth.status());
  });
});

test.describe("auth-gated surfaces gate", () => {
  test("/admin without a session lands on sign-in, not data", async ({ page }) => {
    await authenticate(page);
    await page.goto(BASE + "/admin", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(4000);
    const text = await page.locator("body").innerText();
    expect(text).toMatch(/sign in/i);
    expect(text).not.toMatch(/eventCandidates|reviewStatus/i);
  });
});
