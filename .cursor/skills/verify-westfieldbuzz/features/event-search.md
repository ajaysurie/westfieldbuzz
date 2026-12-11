# Event search

`/search` (`SearchExperience` + `SearchForm`) turns a sentence into structured intent via `POST /api/event-search`, then ranks stored events. The model does not invent events. Home search (`#home-search`) only hands off the sentence through `sessionStorage` key `westfieldbuzz:search-handoff`.

## Sub-features

- Form: `#event-search` (sr-only label `Describe the event you want`), submit button **Search** / **Searching…**.
- First-search loading: while `loading` and no result yet, the "Try a sentence" panel is replaced by a `role="status"` panel **Searching the calendar…** ("Interpreting your request, then checking upcoming events.") with three pulsing skeleton cards. On refinements the previous results stay visible under `aria-busy` — the loading panel does not return.
- After success: `[aria-label="Interpreted search filters"]` chips (`aria-label="Remove {label} filter"`), `.search-provenance` (`{n} events searched`; the `title` tooltip carries `{matchedCount} matched`).
- Results: `.search-kicker` **Top picks**, `a.search-card` (`aria-label="View {title}"`), or **No exact matches yet** ("Nothing on the calendar matches every part of that yet…" + `• {suggestion}` list + `Browse the calendar` link).
- Fallback notice (status, `[data-search-fallback]`): `These are simple keyword matches for now.` when `fallbackUsed` (`SearchNotice.tsx`).
- Examples on empty start: `Free live music Friday night`, `Indoors Saturday morning for a 5-year-old`, `Not sports, within 15 minutes`.
- **Save this search** (`aria-pressed`) requires auth; anonymous click goes to `/login`. Do not follow that on production.

## How to get to it (user POV)

Type a sentence in `#home-search` on `/` and submit, click a starter chip, follow **Describe it in a sentence.** on `/events`, or open `/search` (optional `?q=`).

## Driving it with Playwright

```bash
VERIFY_BASE_URL="$VERIFY_BASE_URL" node .cursor/skills/verify-westfieldbuzz/helpers/drive.mjs --feature event-search
```

Smoke (`app/e2e/smoke.spec.ts` "a sentence returns parsed chips…"): fill `input#event-search, input[type='search'], input[type='text']` with `something fun for kids this weekend`, Enter, wait up to 20s, `[data-search-fallback]` must be absent, body must match `/events searched/i`. That smoke is strict (fails on parser fallback or empty inventory without provenance). `drive.mjs` records `parser-fallback` / `no-matches` / `results` instead of forcing a product fix.

Local without `AI_GATEWAY_API_KEY`: expect the controlled unavailable/fallback path, not a hang.

## Gotchas

- `#event-search` has **no** `type="search"` (plain text input). `#home-search` does. Smoke already ORs both.
- Parser fallback and AI copy quality are product bugs; verification reports them. Do not patch prompts here.
- Search can take ~20s (route + model). Use the existing timeout, do not shorten it. `drive.mjs` waits a flat 20s — a slower search snapshots the "Searching the calendar…" loading panel and classifies `unknown`, which is a slow-response observation, not a broken drive.
- The Search button is `disabled` until React state sees input text — a `fill()` that lands before hydration leaves it disabled forever. `drive.mjs` types via `pressSequentially` after `networkidle` for that reason; hand-written recipes should do the same.
- Saving searches writes Firestore as the signed-in user. Skip unless you have a disposable `westfieldbuzz-dev` account.
