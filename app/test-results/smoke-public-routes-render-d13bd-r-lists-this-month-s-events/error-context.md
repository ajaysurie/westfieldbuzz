# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: smoke.spec.ts >> public routes render on live data >> the month calendar lists this month's events
- Location: e2e/smoke.spec.ts:51:7

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('article.event-card').first()
Expected: visible
Timeout: 20000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 20000ms
  - waiting for locator('article.event-card').first()

```

```yaml
- navigation "Primary navigation":
  - link "Westfield Buzz":
    - /url: /
    - img "Westfield Buzz"
  - list:
    - listitem:
      - link "This week":
        - /url: /
    - listitem:
      - link "Weekend":
        - /url: /weekend
    - listitem:
      - link "Calendar":
        - /url: /events
    - listitem:
      - link "Get the list":
        - /url: /subscribe
- main:
  - paragraph: Events around town
  - heading "Plan what's next." [level=1]
  - paragraph: Browse the local agenda or choose a day on the full calendar.
  - region "Calendar controls":
    - group "Event view":
      - button "Agenda"
      - button "Calendar" [pressed]
    - button "Previous month or day": ←
    - button "Today"
    - button "Next month or day": →
  - region "Next seven days":
    - button "Fri 11 Open":
      - text: Fri
      - strong: "11"
      - text: Open
    - button "Sat 12 Open":
      - text: Sat
      - strong: "12"
      - text: Open
    - button "Sun 13 Open":
      - text: Sun
      - strong: "13"
      - text: Open
    - button "Mon 14 Open":
      - text: Mon
      - strong: "14"
      - text: Open
    - button "Tue 15 Open":
      - text: Tue
      - strong: "15"
      - text: Open
    - button "Wed 16 Open":
      - text: Wed
      - strong: "16"
      - text: Open
    - button "Thu 17 Open":
      - text: Thu
      - strong: "17"
      - text: Open
  - region "Filter by category":
    - button "All events" [pressed]
    - button "Family & Kids"
    - button "Arts & Culture"
    - button "Sports & Recreation"
    - button "Music"
    - button "Food & Drink"
    - button "Community"
    - button "Health & Wellness"
    - button "Entertainment"
    - button "History"
    - button "Markets"
  - region "Month calendar":
    - button "Previous month"
    - heading "December 2026" [level=2]
    - button "Today"
    - button "Next month"
    - button "December 1, no events": "1"
    - button "December 2, no events": "2"
    - button "December 3, no events": "3"
    - button "December 4, no events": "4"
    - button "December 5, no events": "5"
    - button "December 6, no events": "6"
    - button "December 7, no events": "7"
    - button "December 8, no events": "8"
    - button "December 9, no events": "9"
    - button "December 10, no events": "10"
    - button "December 11, no events, today": "11"
    - button "December 12, no events": "12"
    - button "December 13, no events": "13"
    - button "December 14, no events": "14"
    - button "December 15, no events": "15"
    - button "December 16, no events": "16"
    - button "December 17, no events": "17"
    - button "December 18, no events": "18"
    - button "December 19, no events": "19"
    - button "December 20, no events": "20"
    - button "December 21, no events": "21"
    - button "December 22, no events": "22"
    - button "December 23, no events": "23"
    - button "December 24, no events": "24"
    - button "December 25, no events": "25"
    - button "December 26, no events": "26"
    - button "December 27, no events": "27"
    - button "December 28, no events": "28"
    - button "December 29, no events": "29"
    - button "December 30, no events": "30"
    - button "December 31, no events": "31"
  - region "This month":
    - paragraph: Calendar selection
    - heading "This month" [level=2]
    - text: 0 shown
    - heading "No published events yet" [level=3]
    - paragraph: The local calendar is still being assembled. Nothing is wrong with your filters.
  - paragraph:
    - text: Every event links back to its source and shows when it was last checked. Looking for something specific?
    - link "Describe it in a sentence.":
      - /url: /search
- contentinfo:
  - paragraph: Westfield Buzz
  - paragraph: Local events around Westfield and nearby towns.
  - paragraph:
    - text: Built by
    - link "Ajay Surie":
      - /url: https://www.ajaysurie.com
    - text: ", Westfield dad & resident."
  - paragraph:
    - text: "Say hello:"
    - link "hello@westfieldbuzz.com":
      - /url: mailto:hello@westfieldbuzz.com
  - navigation "Footer navigation":
    - link "This week":
      - /url: /
    - link "Calendar":
      - /url: /events
    - link "Subscribe in your calendar":
      - /url: webcal://www.westfieldbuzz.com/calendar.ics
    - link "Get the Friday list":
      - /url: /subscribe
    - link "Sources":
      - /url: /sources
    - link "Suggest an event or fix":
      - /url: /feedback
    - link "For agents":
      - /url: /agents
    - link "Privacy":
      - /url: /privacy
    - link "Data deletion":
      - /url: /data-deletion
  - paragraph: © 2026 Westfield Buzz
- alert
```

# Test source

```ts
  1   | import { test, expect, type Page } from "@playwright/test";
  2   | import { weekendWindow } from "../src/lib/events/weekend";
  3   | 
  4   | const BASE = process.env.E2E_BASE_URL;
  5   | const SHARE = process.env.E2E_SHARE_URL;
  6   | 
  7   | test.skip(!BASE, "E2E_BASE_URL not set — smoke suite only runs against a deployment");
  8   | 
  9   | /** Vercel SSO: visiting the share link once sets the auth cookie for the context. */
  10  | async function authenticate(page: Page): Promise<void> {
  11  |   if (!SHARE) return;
  12  |   await page.goto(SHARE, { waitUntil: "domcontentloaded" });
  13  |   await page.waitForTimeout(2500);
  14  | }
  15  | 
  16  | const ERROR_MARKERS = /couldn't check|Something went wrong|Application error|Internal Server Error|didn't load|did not load/i;
  17  | 
  18  | /** "YYYY-MM" of the month the month-calendar check should look at, in Eastern time. */
  19  | function calendarMonthToCheck(now = new Date()): string {
  20  |   const eastern = (date: Date) => new Intl.DateTimeFormat("en-CA", {
  21  |     timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  22  |   }).format(date);
  23  |   const today = eastern(now);
  24  |   const tomorrow = eastern(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  25  |   // Late on a month's last day every event in it may be over; check the next month.
  26  |   return (today.slice(0, 7) === tomorrow.slice(0, 7) ? today : tomorrow).slice(0, 7);
  27  | }
  28  | 
  29  | test.describe("public routes render on live data", () => {
  30  |   for (const path of ["/", "/events", "/weekend", "/search", "/subscribe", "/privacy", "/data-deletion"]) {
  31  |     test(`${path} renders without an error state`, async ({ page }) => {
  32  |       await authenticate(page);
  33  |       await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
  34  |       await page.waitForTimeout(5000);
  35  |       const text = await page.locator("body").innerText();
  36  |       expect(text).not.toMatch(ERROR_MARKERS);
  37  |       expect(text.length).toBeGreaterThan(200);
  38  |     });
  39  |   }
  40  | 
  41  |   test("the agenda shows at least one current event", async ({ page }) => {
  42  |     await authenticate(page);
  43  |     await page.goto(BASE + "/events", { waitUntil: "domcontentloaded" });
  44  |     await page.waitForTimeout(6000);
  45  |     // The freshness contract makes this the canary: only recently verified
  46  |     // events are listed, so an empty agenda means ingestion has been down
  47  |     // long enough for the site to go dark.
  48  |     await expect(page.locator("article.event-card").first()).toBeVisible({ timeout: 15_000 });
  49  |   });
  50  | 
  51  |   test("the month calendar lists this month's events", async ({ page }) => {
  52  |     await authenticate(page);
  53  |     await page.goto(`${BASE}/events?view=calendar&month=${calendarMonthToCheck()}`, { waitUntil: "domcontentloaded" });
> 54  |     await expect(page.locator("article.event-card").first()).toBeVisible({ timeout: 20_000 });
      |                                                              ^ Error: expect(locator).toBeVisible() failed
  55  |   });
  56  | 
  57  |   test("/weekend is rendered for this weekend, not the one it was built in", async ({ request, page }) => {
  58  |     await authenticate(page);
  59  |     const html = await (await request.get(BASE + "/weekend")).text();
  60  |     expect(html).toContain(weekendWindow(new Date()).label);
  61  |   });
  62  | 
  63  |   test("shared links carry a preview image", async ({ request, page }) => {
  64  |     await authenticate(page);
  65  |     for (const path of ["/", "/weekend", "/subscribe"]) {
  66  |       const html = await (await request.get(BASE + path)).text();
  67  |       expect(html, path).toMatch(/<meta property="og:image" content="https:\/\/[^"]+"/);
  68  |     }
  69  |   });
  70  | });
  71  | 
  72  | test.describe("search behaves end to end", () => {
  73  |   test("a sentence returns parsed chips and results without silent fallback", async ({ page }) => {
  74  |     await authenticate(page);
  75  |     await page.goto(BASE + "/search", { waitUntil: "domcontentloaded" });
  76  |     await page.waitForTimeout(3000);
  77  |     const input = page.locator("input#event-search, input[type='search'], input[type='text']").first();
  78  |     await input.fill("something fun for kids this weekend");
  79  |     await input.press("Enter");
  80  |     await page.waitForTimeout(20_000);
  81  |     const text = await page.locator("body").innerText();
  82  |     // The exact regression this suite exists for: the model path degrading
  83  |     // silently to keyword matching (Gemini timeout, schema-dialect rejection).
  84  |     await expect(page.locator("[data-search-fallback]")).toHaveCount(0);
  85  |     expect(text).toMatch(/events searched/i);
  86  |   });
  87  | });
  88  | 
  89  | test.describe("cron auth holds", () => {
  90  |   test("ingest rejects without the bearer and rejects a bad group", async ({ request, page }) => {
  91  |     await authenticate(page);
  92  |     const unauth = await request.get(BASE + "/api/cron/ingest?group=core-libraries");
  93  |     expect([401, 403]).toContain(unauth.status());
  94  |   });
  95  | });
  96  | 
  97  | test.describe("auth-gated surfaces gate", () => {
  98  |   test("/admin without a session lands on sign-in, not data", async ({ page }) => {
  99  |     await authenticate(page);
  100 |     await page.goto(BASE + "/admin", { waitUntil: "domcontentloaded" });
  101 |     await page.waitForTimeout(4000);
  102 |     const text = await page.locator("body").innerText();
  103 |     expect(text).toMatch(/sign in/i);
  104 |     expect(text).not.toMatch(/eventCandidates|reviewStatus/i);
  105 |   });
  106 | });
  107 | 
```