# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Lexi is a vocabulary-learning app: users add English words, the backend enriches each one via a dictionary lookup (definition, part of speech, example sentence, audio), and words are reviewed in flashcard sessions scheduled by the SM-2 spaced-repetition algorithm. See `docs/PRD.md` for full product scope and decisions. Auth is built; the database schema for words, cards and reviews exists, the SM-2 scheduler (`apps/api/src/lib/sm2.ts`) and dictionary lookup client (`apps/api/src/lib/dictionary.ts`) exist, and the cards API (`/cards`) lets users add, list, annotate and remove words; there are no review routes and no web screens for words or reviews yet — `docs/implementation-plan.md` has the PR-by-PR plan.

pnpm workspace monorepo:
- `apps/api` — Hono + Drizzle ORM + `pg`, PostgreSQL, TypeScript.
- `apps/web` — Next.js (App Router) + TanStack Query + MUI + react-hook-form, TypeScript.
- `packages/shared` — zod schemas/types shared between `api` and `web`, consumed as raw TypeScript source (not built — see Gotchas).

## Commands

Install once at the root (`pnpm install`); it covers all workspace packages.

```bash
pnpm dev:api              # run apps/api (tsx watch)
pnpm dev:web              # run apps/web (next dev)
pnpm build                # pnpm -r build (currently only apps/web has a real build step)
pnpm test                 # vitest run in every package that has a test script
pnpm lint                 # eslint . (root-level flat config, whole monorepo in one pass)
pnpm typecheck            # tsc --noEmit in every package
pnpm db:generate          # drizzle-kit generate (apps/api)
pnpm db:migrate           # apply pending migrations (apps/api)
```

Per-package equivalents: `pnpm --filter api <script>`, `pnpm --filter web <script>`, `pnpm --filter @lexi/shared <script>`.

Run a single test file: `pnpm --filter api exec vitest run src/lib/__tests__/password.test.ts` (or `--filter web`, `--filter @lexi/shared`). Vitest's default watch mode also works: `pnpm --filter web exec vitest src/app/register/__tests__/page.test.tsx`.

Local Postgres: `docker compose up -d postgres` (or Postgres.app / any local Postgres — `apps/api/.env`'s `DATABASE_URL` just needs to point at it). Copy `apps/api/.env.example` → `.env` and `apps/web/.env.example` → `.env` before running either app; `apps/api`'s `JWT_SECRET` must be at least 32 characters.

**`apps/api` tests need a running Postgres.** `pnpm test` (and any `apps/api` vitest run) uses `DATABASE_URL_TEST` (default `postgres://lexi:lexi@localhost:5432/lexi_test`, so the docker compose Postgres works out of the box). Vitest's `globalSetup` (`src/test-utils/global-setup.ts`) creates that database if it's missing and applies the Drizzle migrations; `vitest.config.ts` points the app's `DATABASE_URL` at it. The database name must end in `_test` — tests truncate every table, so anything else is refused. CI runs the same against a `postgres` service in `.github/workflows/ci.yml`.

## Architecture

**Shared contracts.** `packages/shared` holds zod schemas (`registerSchema`, `loginSchema`, `userSchema`, etc.) that are the single source of truth for API request/response shapes. Both `apps/api` (via `@hono/zod-validator`) and `apps/web` (via `@hookform/resolvers/zod` in forms, and to decode API responses) import the same schemas from `@lexi/shared`. It has no build step — `main`/`types` point straight at `src/index.ts` — so `apps/web/next.config.ts` must list it in `transpilePackages` or Turbopack fails to resolve it (see Gotchas).

**Backend** (`apps/api/src`): `app.ts` builds and exports the Hono `app` (CORS, routes); `index.ts` only starts the server, so tests can call `app.request(...)` without opening a port. `routes/auth.ts` defines `POST /auth/register|login|logout`, `GET /auth/me`. `routes/cards.ts` (all behind `requireAuth`, always scoped to the current user's cards) defines `POST /cards` (`{ term }`, normalized by the shared `addCardSchema`; uses the cached `words` row or calls `lookupWord` and caches the result; `201` card · `404` word not found · `409` already in the list · `502` dictionary unavailable), `GET /cards` (newest first, with the word), `PATCH /cards/:id` (`{ note }`) and `DELETE /cards/:id`; another user's card is a `404`, a non-UUID id a `400`. A user's word is called a *card* in the API because it holds per-user state (note + SM-2 schedule) on top of the shared `words` entry; `cardSchema`/`cardListSchema` in `@lexi/shared` are the response shapes. Passwords are hashed with `bcryptjs` (`lib/password.ts`). `lib/dictionary.ts`'s `lookupWord(term)` calls the Free Dictionary API (`api.dictionaryapi.dev`, 5 s timeout) and returns one `DictionaryEntry` (first meaning with a definition, that definition's own example or `null`, first http(s) audio URL or `null`); it throws `WordNotFoundError` on a 404 or no usable definition and `DictionaryUnavailableError` on network errors, timeouts, non-404 error statuses or an unexpected body. Its tests stub `fetch` with real saved responses in `lib/__tests__/fixtures/`. `lib/sm2.ts`'s `scheduleReview(card, grade, now)` is the pure SM-2 scheduler: it maps the shared `ReviewGrade` buttons (`again`/`hard`/`good`/`easy`, `reviewGradeSchema` in `@lexi/shared`) to SM-2 qualities 1/3/4/5 via `GRADE_QUALITY`, and returns the next ease factor (rounded to hundredths, floor 1.3), interval, repetitions and `dueAt` (now + whole 24-hour days). Sessions are JWTs signed via `hono/jwt` (`lib/session.ts`) stored in an httpOnly `lexi_session` cookie; `middleware/auth.ts`'s `requireAuth` reads that cookie and is the actual authorization boundary. `db/schema.ts` is the Drizzle table definitions and relations: `users` (with an IANA `timezone`, default `UTC`, sent by the web register form and used for day boundaries), `words` (a shared cache of dictionary lookups, one row per normalized term), `cards` (one per user per word: personal note + SM-2 state `ease_factor`/`interval_days`/`repetitions`/`due_at`), and `reviews` (append-only grade log, 0–5, for streaks/stats). Deleting a user or card cascades to its cards/reviews; a cached `words` row can't be deleted while a card uses it; `db/client.ts` wires up the `pg` Pool + Drizzle instance; migrations live in `apps/api/drizzle/` (generated by `drizzle-kit`, applied by `db/migrate.ts` — commit both the `.sql` files and `drizzle/meta/`). CORS (`hono/cors` in `src/app.ts`) is scoped to `WEB_ORIGIN` with `credentials: true` — required because the web app calls the API cross-origin with cookies; don't remove it.

**Frontend auth flow** (`apps/web/src`): `proxy.ts` (Next 16's renamed `middleware.ts` — see Gotchas) redirects based only on *presence* of the `lexi_session` cookie, for UX; it does not validate the JWT — `requireAuth` on the API is the real enforcement. Data fetching goes through a small plain-`fetch` client: `lib/api/http.ts`'s `apiRequest` wraps `fetch` (always `credentials: "include"`) and throws typed `Error` subclasses (`NetworkError`, `HttpError` with `status`), `lib/api/auth.ts` builds the auth-specific async calls on top of it and decodes responses against the `@lexi/shared` zod schemas via `decode`, and those functions are passed straight to TanStack Query as `queryFn`/`mutationFn` (forwarding the query's `AbortSignal` where relevant) — see `lib/query/auth.ts` for the pattern (`useMe`, `useRegister`, `useLogin`, `useLogout`). Retries, caching and cancellation are TanStack Query's job; don't add a separate effect system on top. `providers/app-providers.tsx` wires up MUI's theme/`AppRouterCacheProvider` and the `QueryClientProvider`. The `/login` and `/register` forms are inlined directly into their `page.tsx` files (no separate `components/` directory) since each is single-use; each page file exports both a named function (`LoginPage`/`RegisterPage`, for tests to import) and the default export Next.js requires.

## Conventions specific to this repo

- **No default exports/imports** in application code — use named exports/imports everywhere. Enforced by `eslint.config.mjs`'s `no-restricted-syntax` rule. The only exemptions (configured in that same file) are places with no alternative by contract: Next.js's `page.tsx`/`layout.tsx`/etc. (framework requires a default-exported component) and tool config files (`vitest.config.ts`, `drizzle.config.ts`, `next.config.ts`, `eslint.config.mjs` itself) whose underlying packages only ship a default export.
- **All filenames are kebab-case, with no exceptions** — enforced by `eslint-plugin-unicorn`'s `filename-case` rule in `eslint.config.mjs` (`case: "kebabCase"`). This applies to React component files too (`register-form.tsx`); only the exported component identifier stays PascalCase (`export function RegisterForm()`), since React/JSX requires that.
- **Tests live in a `__tests__` subfolder next to the file they test** (e.g. `src/lib/__tests__/password.test.ts`), not as a sibling `*.test.ts`. The `__tests__` directory name is explicitly exempted from the filename-case rule.
- **API route tests are integration tests against the test database** — see `apps/api/src/routes/__tests__/auth.test.ts`: call `app.request(...)` (helpers in `src/test-utils/http.ts`: `postJson`/`jsonRequest`, `sessionCookie`, and `createSignedInUser`, which inserts a user and signs a session without bcrypt), `beforeEach(resetDatabase)` (from `src/test-utils/reset-database.ts`) and `afterAll(() => pool.end())`. Test files run one at a time (`fileParallelism: false`) because they share that database. Routes that call the dictionary mock `lookupWord` with `vi.mock("../../lib/dictionary", …)`, keeping the real error classes (see `routes/__tests__/cards.test.ts`).

## Gotchas

- **TypeScript 7 vs. `typescript-eslint`**: `apps/api`, `apps/web`, and `packages/shared` each depend on real `typescript@^7`. But `typescript-eslint` (used by the root `eslint.config.mjs`) hard-errors on TypeScript 7. The root `package.json`'s own `typescript` devDependency is therefore aliased to `npm:@typescript/typescript6` (the official compat shim) — this only affects what the root-level lint config resolves; because pnpm doesn't hoist across workspace packages, each app/package still typechecks with real TypeScript 7 independently. Don't "fix" the root alias back to `^7` — it will break `pnpm lint` again.
- **`apps/web` runs Next.js 16**, which has breaking changes versus older Next versions (training-data-era APIs may not apply). Notably `middleware.ts` is renamed to `proxy.ts` (exported function renamed `middleware` → `proxy`). Check `apps/web/node_modules/next/dist/docs/` before assuming an App Router API/convention is current. `apps/web/AGENTS.md`/`CLAUDE.md` are generated by `next dev` itself (referencing this) and are meant to be committed, not deleted.
- **`packages/shared` is unbuilt raw TypeScript.** Turbopack won't transpile a workspace package by default; `apps/web/next.config.ts` sets `transpilePackages: ["@lexi/shared"]` to handle this. If a new shared package is added later, it needs the same treatment.
