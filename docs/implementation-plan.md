# Lexi — MVP Implementation Plan

This plan covers the rest of the MVP described in [`PRD.md`](./PRD.md). Auth (PRD feature 1) is done. This document covers features 2–5: word management, the SM-2 review engine, the dashboard and audio playback.

## Decisions this plan assumes

These are the defaults the PRs below are built on. Change them here before the PR that depends on them starts.

| # | Question | Decision | Used in |
|---|---|---|---|
| D1 | How the four buttons map to SM-2 grades (0–5) | Again = 1, Hard = 3, Good = 4, Easy = 5. Plain SM-2: Hard still passes but lowers the ease factor. | PR 3 |
| D2 | What counts as "learned" | A card whose `interval_days` is at least 21. | PR 9 |
| D3 | Day boundary for "due today" and the streak | Store an IANA `timezone` on `users` (default `UTC`). The browser sends `Intl.DateTimeFormat().resolvedOptions().timeZone` at register. | PR 2, PR 9 |
| D4 | Dictionary result with several meanings | Keep the first meaning that has a definition and its first definition, that definition's own example (or none, rather than borrowing one from another sense), and the first non-empty audio URL. | PR 4 |
| D5 | Dictionary lookup finds nothing | Reject with 404 "Word not found". Manual entry is post-MVP. | PR 5 |
| D6 | A card graded Again during a session | The server schedules it for tomorrow (SM-2). The client also shows it again at the end of the current session, without sending another grade. | PR 8 |
| D7 | Dictionary provider | [Free Dictionary API](https://dictionaryapi.dev/) (`https://api.dictionaryapi.dev/api/v2/entries/en/<word>`): free, no key, includes audio. | PR 4 |
| D8 | When a card can be reviewed | Any time on its due date in the user's local timezone, not only after its exact due time. Intervals are whole days, so a few hours early barely matters, and the dashboard's "due today" count then matches what the review page offers. | PR 7, PR 9 |

## PR overview

```
PR 0  docs: move PRD, add this plan
PR 1  api: integration test harness + email normalization
PR 2  api: words / cards / reviews schema          ─┐
PR 3  api: SM-2 engine (pure function)              │  PRs 2, 3 and 4 have no
PR 4  api: dictionary lookup client                ─┘  dependencies on each other
PR 5  api+shared: cards API (add/list/edit/remove)   needs 1, 2, 4
PR 6  web: words page                                needs 5
PR 7  api+shared: review API                         needs 1, 2, 3
PR 8  web: review session + audio                    needs 7
PR 9  api+web: stats API + dashboard                 needs 7
PR 10 production hardening                           before first deploy
```

After PR 1, PRs 2, 3 and 4 can run in parallel, and so can the API and web halves of each feature.

Every PR must pass `pnpm lint`, `pnpm typecheck` and `pnpm test`, and follow the repo conventions in `CLAUDE.md`: named exports only, kebab-case filenames, tests in a `__tests__` folder next to the code.

---

## PR 0 — Docs: move PRD, add plan

- Move `PRD.md` → `docs/PRD.md` and update the reference in `CLAUDE.md`. This is already staged.
- Add this file.

## PR 1 — API integration test harness + email normalization

Every later API PR needs route-level tests. Set that up once, here.

- **Split the app from the server.** Move the `Hono` app construction from `apps/api/src/index.ts` into `src/app.ts` and export it as `app`. `index.ts` keeps only `serve(...)`. Tests then call `app.request(...)` without opening a port.
- **Test database.**
  - Add `DATABASE_URL_TEST` to `.env.example`.
  - A Vitest `globalSetup` runs the Drizzle migrations against it.
  - A shared helper truncates all tables between tests.
  - Have `docker-compose.yml`'s Postgres create a `lexi_test` database, through an init script.
- **CI.** Add a `postgres:16-alpine` service to `.github/workflows/ci.yml` and set `DATABASE_URL_TEST` for the test step.
- **Auth route tests.** Cover:
  - register: success, duplicate email (409), invalid body (400)
  - login: success, wrong password (401)
  - `/auth/me` with and without the cookie
  - logout clears the cookie
- **Email normalization.** Add `.trim().toLowerCase()` to the email field in `registerSchema` and `loginSchema` in `packages/shared`. API and web both pick it up, and `Foo@x.com` / `foo@x.com` can no longer be two accounts. Add a shared schema test for it.

## PR 2 — Data model: words, cards, reviews

One migration, generated with `pnpm db:generate`. Commit both the `.sql` file and `drizzle/meta/`.

**`users`** (changed)
- add `timezone text not null default 'UTC'` (D3)
- `registerSchema` gets an optional `timezone` field, validated as an IANA zone with `Intl.supportedValuesOf("timeZone")`. The register page sends the browser's zone.

**`words`**: a shared cache of dictionary lookups, one row per term across all users.

| column | type | notes |
|---|---|---|
| `id` | uuid pk | |
| `term` | text, unique | normalized: trimmed, lowercased |
| `part_of_speech` | text | |
| `definition` | text | |
| `example` | text, nullable | |
| `audio_url` | text, nullable | |
| `fetched_at` | timestamptz | |

**`cards`**: one row for each word a user has added.

| column | type | notes |
|---|---|---|
| `id` | uuid pk | |
| `user_id` | uuid → `users.id`, on delete cascade | |
| `word_id` | uuid → `words.id` | |
| `note` | text, nullable | user's personal note |
| `ease_factor` | real, default 2.5 | SM-2 |
| `interval_days` | integer, default 0 | SM-2 |
| `repetitions` | integer, default 0 | SM-2: consecutive passing reviews |
| `due_at` | timestamptz, default now() | |
| `created_at` | timestamptz, default now() | |

- unique `(user_id, word_id)`
- index `(user_id, due_at)`

**`reviews`**: an append-only log, used for the streak and future stats.

| column | type | notes |
|---|---|---|
| `id` | uuid pk | |
| `card_id` | uuid → `cards.id`, on delete cascade | |
| `user_id` | uuid → `users.id`, on delete cascade | denormalized, so stats don't need a join |
| `grade` | smallint | SM-2 grade 0–5, after mapping via D1 |
| `reviewed_at` | timestamptz, default now() | |

- index `(user_id, reviewed_at)`

Tests: a migration smoke test, using the PR 1 harness, that inserts a user, word, card and review and checks the cascade deletes.

## PR 3 — SM-2 engine

A pure function in `apps/api/src/lib/sm2.ts`, with no database access:

```ts
type CardSchedule = { easeFactor: number; intervalDays: number; repetitions: number };
type ReviewGrade = "again" | "hard" | "good" | "easy";

export function scheduleReview(card: CardSchedule, grade: ReviewGrade, now: Date): CardSchedule & { dueAt: Date };
```

How it schedules:
- **Map the button to a grade.** Use D1 to turn the button into `q`.
- **Failed review (`q < 3`):**
  - `repetitions = 0`
  - `intervalDays = 1`
- **Passed review (`q ≥ 3`):**
  - `intervalDays` is 1 if `repetitions == 0`, 6 if `repetitions == 1`, otherwise `round(intervalDays × easeFactor)`
  - then `repetitions += 1`
- **Ease factor.** Update it on every review: `EF' = EF + (0.1 − (5 − q)(0.08 + (5 − q) × 0.02))`. Clamp it to at least 1.3.
- **Due date.** `dueAt = now + intervalDays` days.

Put `ReviewGrade` in `packages/shared` as a zod enum (`reviewGradeSchema`), so the web buttons and the API agree.

Unit tests:
- the first three passing reviews give intervals 1 → 6 → round(6 × EF)
- Again resets repetitions and the interval
- the ease factor never drops below 1.3, even after repeated Again
- Easy raises EF by 0.1, Good leaves it unchanged, Hard lowers it by 0.14
- `dueAt` arithmetic is correct across a DST change. Compute it in UTC milliseconds.

## PR 4 — Dictionary lookup client

`apps/api/src/lib/dictionary.ts`:

```ts
export type DictionaryEntry = { term: string; partOfSpeech: string; definition: string; example: string | null; audioUrl: string | null };
export class WordNotFoundError extends Error {}
export class DictionaryUnavailableError extends Error {}
export async function lookupWord(term: string): Promise<DictionaryEntry>;
```

- `fetch` with `AbortSignal.timeout(5000)`.
- 404 → `WordNotFoundError`. Network error, timeout, 5xx, or a response that doesn't match the schema → `DictionaryUnavailableError`.
- Validate the response with a local zod schema, then pick the fields per D4. Words with several entries (e.g. "bank") are flattened in order. Normalize protocol-relative audio URLs (`//ssl.gstatic.com/...`) to `https:`.
- Unit tests stub `fetch` with saved JSON fixtures in `__tests__/fixtures/`:
  - a normal word
  - a word with several meanings
  - a word with no audio
  - 404
  - 500
  - timeout
  - malformed JSON

## PR 5 — Cards API

Shared schemas in a new `packages/shared/src/cards.ts`, re-exported from the package index:
- `addCardSchema` (`{ term }`: trimmed, 1–64 chars, letters / spaces / hyphens / apostrophes)
- `updateCardSchema` (`{ note: string | null }`, max 1000 chars)
- `cardSchema` (card id, note, schedule fields, `dueAt`, `createdAt`, and a nested `word`)

Routes live in `apps/api/src/routes/cards.ts`. All of them sit behind `requireAuth` and only ever touch `cards.user_id = currentUser`.

| Route | Behaviour |
|---|---|
| `POST /cards` | Normalize the term. Use the cached `words` row if there is one, otherwise call `lookupWord` and insert it. Create the card, due now. Responses: `201` card · `404` word not found · `409` already in your list · `502` dictionary unavailable |
| `GET /cards` | The user's cards with their word, newest first. No pagination for the MVP. |
| `PATCH /cards/:id` | Update the note. `404` if the card doesn't belong to the user. |
| `DELETE /cards/:id` | Remove the card; its reviews cascade. The `words` cache row stays. `204` / `404`. |

Tests mock `lookupWord` with `vi.mock`. They cover each status above, the cache-hit path (no lookup call), and that one user can't read, edit or delete another user's card.

## PR 6 — Web: words page

- `lib/api/cards.ts`: calls built on `apiRequest` + `decode`, matching `lib/api/auth.ts`.
- `lib/query/cards.ts`: `useCards`, `useAddCard`, `useUpdateCardNote`, `useDeleteCard`. The mutations invalidate `["cards"]`, and later `["stats"]` too.
- `app/words/page.tsx`:
  - an add-word form (react-hook-form + `addCardSchema`). Server errors show under the field: "Word not found", "Already in your list", "Dictionary is unavailable, try again".
  - a list showing each word, its part of speech, definition and example, with an inline note editor and a delete button. Ask for confirmation in an MUI dialog, not `window.confirm`.
- Add `/words` to `PROTECTED_PATHS` and the `matcher` in `proxy.ts`.
- Add a minimal app bar to `layout.tsx` linking Dashboard / Words / Review, with the log-out button.
- Tests cover form validation, showing a 404 error, and the list rendering, with the API module mocked.

## PR 7 — Review API

Shared: `reviewSchema` (`{ cardId, grade: reviewGradeSchema }`).

| Route | Behaviour |
|---|---|
| `GET /reviews/due?limit=20` | Cards due before the end of the user's local day (D8), oldest first, with their word. |
| `POST /reviews` | In one transaction: lock the card with `SELECT … FOR UPDATE`, run `scheduleReview`, update the card, insert the `reviews` row. Returns the updated card. `404` if the card isn't the user's. `409` if the card isn't due today (D8), so a repeated submission (double click, retry) can't advance the schedule twice. This fits D6: the client shows an Again card again without sending another grade. |

Tests cover:
- the due queue includes and excludes cards correctly at the time boundary
- grading updates the schedule and writes a review row
- other users' cards are rejected

## PR 8 — Web: review session + audio

- `app/review/page.tsx` (protected): fetches the due queue once at the start of the session.
- **Card flow:**
  - front: the word and a play-audio button
  - **Reveal** shows the part of speech, definition, example and the user's note
  - four grade buttons
- **Keyboard shortcuts:** Space to reveal, 1–4 to grade.
- **Again within a session (D6):** an Again card is added to the end of the session's local queue.
- **End screen:** how many cards were reviewed, plus a link back to the dashboard.
- **Empty state:** "Nothing due — add more words".
- **Audio:** a small `AudioButton` component wrapping `new Audio(url).play()`, hidden when `audioUrl` is null. A failed play is ignored and logged.
- Grading invalidates `["stats"]` and `["cards"]`.
- Tests cover:
  - reveal → grade calls the mutation with the right grade
  - Again puts the card back in the queue
  - the empty state
  - the audio button is hidden when there's no URL

## PR 9 — Stats API + dashboard

`GET /stats` → `{ dueToday, learned, total, streak }`. All values are computed in the user's `timezone` (D3):
- **`dueToday`:** cards with `due_at` before the end of the user's current local day
- **`learned`:** cards with `interval_days >= 21` (D2)
- **`total`:** all of the user's cards
- **`streak`:** the number of consecutive local days, ending today or yesterday, with at least one review. Compute it with `date_trunc('day', reviewed_at AT TIME ZONE tz)` over recent days, then walk back in code.

Web:
- Replace the placeholder `app/page.tsx` with three stat tiles and a **Start review** button. It's disabled when `dueToday === 0`.
- An empty dashboard for a new user points to the Words page.

Tests cover:
- the streak: today only, yesterday only, a gap, and a review just after local midnight
- the dashboard renders its states

## PR 10 — Production hardening (before first deploy)

- **Cookie / domain layout (decided: proxy through Next).** The browser only talks to the web origin; `next.config.ts` rewrites `/api/*` to `API_ORIGIN`. The session cookie is host-only on the web domain, so no cookie `Domain` setting or production CORS is needed, and it works on any host. Documented under "Production" in `CLAUDE.md`.
- **Rate limiting (decided: in memory, one API instance).** `POST /auth/register` 10/hour per IP; `POST /auth/login` 30/15 min per IP and 10/15 min per email; `POST /cards` 300/hour per IP and 100/hour per user. Next's rewrite doesn't add `X-Forwarded-For`, so the API trusts it only up to `TRUSTED_PROXY_HOPS` (the proxies in front of the web app). The per-email and per-user limits work whatever the IP setup.
- **Logging.** Dictionary outages are logged in `POST /cards`; unhandled errors are logged by `app.onError`, which answers a generic `500`.
- **Accepted limitation:** logout doesn't revoke the JWT, so a stolen token stays valid for its 30-day lifetime. Revisit if needed, e.g. with a `token_version` column on `users`.

## Out of scope for this plan

See PRD §5–6. In particular: manual word entry when the lookup fails, pagination and search of the word list, per-word history views, and the mobile app.
