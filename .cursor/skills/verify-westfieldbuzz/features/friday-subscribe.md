# Friday subscribe

Anonymous visitors can join the generic Friday email from the home strip. Confirm and leave flows are token URLs, not nav items. Account-personalized Friday mail is `/account` after login — out of scope unless you have a test user.

## Sub-features

- Home `#friday-list`, `/weekend` and `/subscribe`: `form[aria-label="Friday email signup"]`, `#friday-email`, submit **Get the list** / **Sending…**. Idle helper text: `We'll send one email to confirm.` Success `role="status"`: `Check your inbox.` plus a note that echoes the address and offers **use a different email** (returns to the form with the address kept). Errors show the server's message, or `Something went wrong. Please try again in a minute.` in `.friday-signup__error`.
- POST `/api/subscriptions` with `{ email }`. Optional `Authorization: Bearer` ID token if the signed-in verified email matches.
- `/subscribe/confirm?token=` (`ConfirmSubscription`): tokenless renders `That link didn't work.` with a **Sign up again** button to `/subscribe`. With a token, h1 `Confirm your Friday list` and a button `Yes, confirm` → `POST /api/subscriptions/confirm` → `router.replace` to `/subscribe/confirmed?status=…`. A `GET /api/subscriptions/confirm?token=` 307 redirect shim also exists for email clients.
- `/subscribe/confirmed` (server component, tokenless-checkable): `status=confirmed|already-confirmed` renders a green check, h1 `You're on the list.` (no promise of a first send date), three facts from `FRIDAY_EXPECTATIONS` (`When / Friday mornings`, `What / Up to 8 local events`, `Stop anytime / Unsubscribe link in every email`) and one `.btn.btn-primary` `See what's on this week` → `/`. Any other/missing status renders `That link didn't work.` + **Sign up again** → `/subscribe`.
- `/unsubscribe?token=` (`UnsubscribeForm`): tokenless → `That link didn't work.` Other states: `Stop the Friday email?` (ready), `You're unsubscribed.` (done), `That didn't go through.` (error, with Try again).
- All three token pages share the `.notice-page` layout and are `noindex`. They carry no eyebrow; the confirmed success state opens with a check mark. A confirm request that fails on the server (503 or network) shows `That didn't go through.` with **Try again**, not the expired-link state.
- Buttons across this flow use `.btn` / `.btn-primary` / `.btn--ghost` (defined in `globals.css`).
- Nav **Get the list** is `a.site-nav__cta[href="/subscribe"]`.

## How to get to it (user POV)

On `/`, scroll to the `#friday-list` strip (`#friday-heading` `Plan your weekend.`) or tap **Get the list** in primary nav / footer **Get the Friday list**. Confirm/unsubscribe only from email links; `/subscribe/confirmed` is reachable bare for a tokenless render check.

## Driving it with Playwright

There is no `drive.mjs` feature id that submits the form (production-safe). Drive the **visible** strip as part of `homepage-this-week` (form and `#friday-email` must be visible). Smoke does not cover signup.

Local/`westfieldbuzz-dev` only, if doctor is local and you intend a write:

1. `goto /#friday-list`
2. `fill #friday-email` with a mailbox you control
3. `getByRole('button', { name: 'Get the list' })`
4. Expect success status **or** the error `<small>` message
5. Record the network status of `POST /api/subscriptions` in evidence

On `VERIFY_BASE_URL=https://westfieldbuzz.com`: **do not submit**. Assert the form is present; that is the proof. Skip confirm/unsubscribe without a token (`skipped: no mailbox token`).

## Gotchas

- Submitting on production creates a real subscriber candidate. Forbidden in this skill's production mode.
- Success copy is "Check your inbox" — confirmation email is the side effect, not an immediate subscribed state. Active or recently pending addresses get the same reply and no email, so the reply never reveals who is on the list.
- `/subscribe` is the standalone signup page (#27).
