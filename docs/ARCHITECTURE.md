# ChickAA: Architecture & Design (draft for review)

> Status: **As built, v1.1.0 (26 Nov 2026).** All 8 phases implemented. Decisions in §0; security review in [SECURITY.md](SECURITY.md).
> Source of truth for scope: [SPEC.md](SPEC.md). This doc covers *how* to build it.

Guiding rule: **the app is a PWA first.** Every choice below is judged on whether it makes the
installed, sometimes-offline phone experience on iOS Safari and Android Chrome reliable. Financial
correctness comes a close second. Everything else comes after those two.

---

## 0. Decisions (agreed)

| # | Decision | Agreed |
|---|----------|--------|
| D1 | Frontend/backend stack | **Vite + React SPA + Hono API, same origin, one deployable** (see §1.1) |
| D2 | What works offline | **Read-only.** With no signal the installed app opens and shows the last-loaded trips, expenses, balances and settlement plan, with a clear **"Offline · view only · last updated <time>"** banner. **Every change (add/edit/delete expense, join, settle, confirm) requires a connection.** |
| D3 | Offline FX rate | Not applicable: expenses can't be recorded offline |
| D4 | Hosting | **Single Docker container (API + static PWA): Render free web service (Singapore) + Neon free Postgres.** Fly.io config kept as an alternative |

> **Deliberate deviation from SPEC §3.4 / §15:** offline expense recording, the IndexedDB outbox and offline sync are **dropped** at the owner's request.
> What's kept: installable PWA, offline app shell, read-only offline viewing (SPEC §3.4 "Available offline" list) with a last-updated time, and duplicate-submission protection.
> This removes the riskiest part of the spec (offline financial writes and conflict merging).

Defaults I've assumed unless you object (spec clean-ups, see §10):
- "Unequal split" and "Exact amount split" are the same thing → merged into **Exact amounts**.
- All payers of one expense pay in **that expense's currency** (no mixed-currency payers on a single expense).
- Members can't be removed once they're involved in any expense. They can leave only if their balance is untouched.
- IDR, JPY, KRW and VND are handled with **0 decimal places**.

---

## 1. Recommended architecture

```
 ┌───────────────────────── Phone / Desktop browser ─────────────────────────┐
 │  Installed PWA (standalone)                                               │
 │  ┌──────────────┐   ┌──────────────────────┐   ┌───────────────────────┐  │
 │  │ React SPA UI │──▶│ Read-only cache      │◀──│ API client (online    │  │
 │  │ (all screens │   │ (IndexedDB, one DB   │   │ writes, idempotency   │  │
 │  │  precached)  │   │  per user)           │   │ keys, saves GETs)     │  │
 │  │              │   └──────────────────────┘   └──────────┬────────────┘  │
 │  └──────────────┘                                         │ fetch /api/v1 │
 │  ┌──────────────────────────────────────┐                 │ (cookie auth) │
 │  │ Service worker (Workbox): app shell, │                 │               │
 │  │ static assets, update prompt.        │                 │               │
 │  │ NO user data in Cache Storage.       │                 │               │
 │  └──────────────────────────────────────┘                 │               │
 └───────────────────────────────────────────────────────────┼───────────────┘
                                                             ▼  HTTPS, same origin
 ┌──────────────────────── Server (one container) ──────────────────────────┐
 │ Hono (Node) ─ serves /api/v1/* and the static PWA build                  │
 │   auth · trips · invites · expenses · fx · ledger · settlement           │
 │   uses packages/core (pure TS financial engine, same code as client)     │
 └───────────────────────────────┬──────────────────────────────────────────┘
                                 ▼
                    PostgreSQL (Drizzle ORM + migrations)
                    Frankfurter FX API (free, no key), cached in DB
```

### 1.1 Why a SPA and not Next.js (D1)

The spec *recommends* Next.js. Serwist (the maintained next-pwa successor) does now support Next 16 / Turbopack, so Next.js is viable.
But for an **offline-first** PWA a plain SPA is the more reliable fit:

| Concern | Vite SPA + Hono | Next.js App Router |
|---|---|---|
| Open `/trips/abc123` with no signal | Works: SW serves the precached `index.html`, router renders from IndexedDB | Dynamic routes aren't precachable. You get an offline fallback page unless every screen is restructured to be client-only |
| Client navigation offline | Pure client routing, no network | App Router fetches RSC payloads per navigation. These need extra caching rules and break in subtle ways |
| Service worker tooling | `vite-plugin-pwa` (Workbox), the most widely used and battle-tested path | Serwist works, but it's a younger integration with bundler-specific setup |
| CSP | Easy, no inline scripts | Needs nonces for inline RSC scripts |
| Server rendering / SEO | Not needed: everything is behind login | Its main strength, which we don't use |

**Recommendation:** Vite + React + TypeScript + Tailwind for the PWA, and Hono on Node for the API.
Hono is lightweight and structured, which satisfies the spec's "NestJS or equivalent". Both ship in **one container on one origin**.
Same-origin matters for PWAs: the session cookie is first-party, which avoids Safari ITP / third-party cookie problems, there's no CORS, and the SW scope stays simple.

### 1.2 Technology list

| Layer | Choice | Notes |
|---|---|---|
| UI | React 19, TypeScript, Tailwind CSS v4, React Router | Mobile-first, accessible components |
| PWA | `vite-plugin-pwa` (Workbox), `injectManifest` mode with our own `sw.ts` | Lets us control the update prompt |
| Local data | Plain IndexedDB (no library), one database per user | Read-only copy of trip GET responses for offline viewing. Never a source of truth |
| Server state fetch | Thin fetch client + TanStack Query for online-only actions | |
| Validation | Zod schemas in `packages/contracts`, shared by client and server | |
| API | Hono on Node 22 | REST, versioned `/api/v1` |
| DB | PostgreSQL 16 + Drizzle ORM + drizzle-kit migrations | |
| Money math | `bigint` minor units; rates as exact decimals (`num / 10^scale`, also bigint) | No floats, ever; a test fails the build if float helpers appear in `packages/core` |
| Passwords | Argon2id via `@node-rs/argon2` | |
| QR | `qrcode` (client-side, so it works offline too) | |
| FX | Frankfurter (`api.frankfurter.dev`, free, no key, ~200 currencies, historical) | Manual rate always available as a fallback |
| Tests | Vitest (unit/integration, incl. property tests with fast-check), Playwright (e2e, offline, installability via Chrome DevTools Protocol, update flow) | Real iOS device testing is manual, see §9 |

---

## 2. Project folder structure

pnpm workspaces monorepo:

```
chickaa/
├─ apps/
│  ├─ web/                      # The PWA
│  │  ├─ public/
│  │  │  ├─ icons/              # 192, 512, maskable-512, apple-touch-icon-180
│  │  │  └─ splash/             # iOS apple-touch-startup-image set (generated)
│  │  ├─ src/
│  │  │  ├─ app/                # router, layout shell, providers
│  │  │  ├─ screens/            # Login, MyTrips, CreateTrip, TripDashboard,
│  │  │  │                      # AddExpense, ExpenseList, Balances, SettleUp, Summary, JoinTrip
│  │  │  ├─ components/         # Brand lockup (ChickAA / 别鸡较), money input, member picker...
│  │  │  ├─ pwa/                # sw.ts, registerSW, UpdateToast, InstallPrompt (+ iOS instructions)
│  │  │  ├─ offline/            # IndexedDB cache, prefetch, staleness, OfflineBanner
│  │  │  ├─ api/                # typed fetch client
│  │  │  └─ styles/
│  │  └─ vite.config.ts         # vite-plugin-pwa + manifest
│  └─ api/                      # Hono server
│     ├─ src/
│     │  ├─ routes/             # auth, trips, invites, expenses, fx, balances, settlements
│     │  ├─ services/           # business logic, transactions
│     │  ├─ middleware/         # session, csrf/origin check, rate-limit, security headers
│     │  ├─ fx/                 # Frankfurter client + DB cache
│     │  └─ server.ts           # also serves apps/web/dist with SPA fallback
│     └─ test/
├─ packages/
│  ├─ core/                     # PURE financial engine, no I/O
│  │  ├─ money.ts  currency.ts  fx.ts  allocate.ts
│  │  ├─ splits.ts  ledger.ts  settlement/
│  │  └─ __tests__/             # written FIRST (spec rule 11)
│  ├─ contracts/                # zod request/response schemas + types
│  └─ db/                       # drizzle schema, migrations, seed
├─ e2e/                         # Playwright: flows, offline, sync, install manifest
├─ docs/  SPEC.md  ARCHITECTURE.md  DECISIONS.md  DEPLOY.md
├─ Dockerfile  docker-compose.yml (local Postgres)  .env.example
└─ .github/workflows/ci.yml     # typecheck, unit, build, migrations, e2e, docker build
```

`packages/core` runs on **both** sides. The client uses it to preview splits and balances, including offline.
The server uses the same code as the **authority**. Server results always overwrite client previews.

---

## 3. PWA implementation (the critical part)

### 3.1 Manifest (`manifest.webmanifest`)

```json
{
  "id": "/",
  "name": "ChickAA (别鸡较)",
  "short_name": "ChickAA",
  "description": "Travel together. Don't sweat the split.",
  "start_url": "/?source=pwa",
  "scope": "/",
  "display": "standalone",
  "display_override": ["standalone"],
  "orientation": "portrait",
  "theme_color": "<brand>",
  "background_color": "<brand-bg>",
  "icons": [
    { "src": "/icons/192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icons/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```

iOS extras in `index.html`: `apple-touch-icon` (180), `apple-mobile-web-app-capable`,
`apple-mobile-web-app-status-bar-style=black-translucent`, `apple-mobile-web-app-title`,
a generated set of `apple-touch-startup-image` splash screens, and
`<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`.
Layout uses `env(safe-area-inset-*)` for the notch and home indicator. Body text inputs are ≥16px so iOS doesn't auto-zoom.

### 3.2 Install experience

- **Android / desktop Chrome & Edge:** capture `beforeinstallprompt` and show our own "Install app" button.
- **iOS Safari:** there's no install prompt API. Detect iOS + not standalone and show a dismissible sheet: *Share → Add to Home Screen*.
- When already running standalone (`display-mode: standalone` / `navigator.standalone`), hide all install UI.
- After first login in the installed app, call `navigator.storage.persist()` to reduce the risk of eviction.

### 3.3 Service worker

Generated by Workbox (`injectManifest`) from `apps/web/src/pwa/sw.ts`:

| Request | Strategy |
|---|---|
| Build assets (hashed JS/CSS/fonts/icons) | **Precache** at install, versioned by Workbox revision hashes |
| Navigations (any route) | **Serve precached `index.html`** (navigation fallback), so every screen opens offline |
| `/api/*` | **Network only, never cached by the SW.** Offline data lives in IndexedDB (§4), not Cache Storage. This keeps user data out of shared caches and makes logout cleanup reliable |
| FX rates | Not SW-cached. Stored per trip in IndexedDB by the sync engine |

- Cache versioning and old-cache cleanup: Workbox `cleanupOutdatedCaches()` + precache revisions.
- Fonts are self-hosted, with no third-party CDN, which keeps CSP and offline simple.

### 3.4 Updates

- `registerType: 'prompt'`. A new SW installs and **waits**; it does *not* `skipWaiting` automatically.
- The app shows a toast: **"New version ready · Refresh"**. Tap → `postMessage('SKIP_WAITING')` → `controllerchange` → reload.
- The toast is held back while a form is open and unsaved, so an update never throws away an expense you're typing.
- The offline cache holds no unsynced data, so on a breaking change it can simply be dropped and re-downloaded. The API stays backward-compatible for one release so an old installed app keeps working until it refreshes.
- On app start and on `visibilitychange → visible`, call `registration.update()` so the installed app notices deploys.

### 3.5 Platform realities we design around

| Reality | What we do |
|---|---|
| **iOS has no background refresh for PWAs** | The cache refreshes when the app opens, on the `online` event and on returning to foreground. Nothing needs to run in the background because there are no pending writes |
| **iOS installed PWA has separate storage/cookies from Safari** | Logging in in Safari doesn't log you into the home-screen app. The installed app has its own login screen, and sessions are long-lived (§7) so you log in once per device |
| **Invite links from WhatsApp open in Safari, not the installed app (iOS)** | The join page works fully in the browser. After joining it says *"Open ChickAA from your home screen"*. "My Trips" also has **Paste invite link** so you can join from inside the installed app |
| Safari may clear website data for sites not used for a while | Home-screen apps are treated better and we request persistent storage. Since the cache is read-only, the worst case is that offline viewing is empty until the next connection. No data can be lost |
| No push notifications | Out of scope anyway |

### 3.6 PWA security

- HTTPS only. HSTS. Strict CSP: `default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; frame-ancestors 'none'`.
- Session is an **httpOnly, Secure, SameSite=Lax cookie**. Nothing auth-related goes in localStorage or IndexedDB.
- IndexedDB database is **named per user** (`chickaa-<userId>`). On logout: delete that database → clear any runtime caches → server revokes the session.
- On login as a different user, the previous user's local DB is never opened.

---

## 4. Offline viewing & online-only writes

### 4.1 Rule
**Reads can be offline. Writes are always online.** The server is the only source of truth, and the phone keeps a read-only copy so you can check balances with no signal.

### 4.2 Read-only cache (as built)

- `apps/web/src/offline/cache.ts`: one IndexedDB database per user, `chickaa-<userId>`, with one store `responses` holding `{ path, data, savedAt }`.
- The API client (`api/client.ts`) stores every successful **GET** for trip data (`/trips`, `/trips/:id`, `/trips/:id/{expenses,balances,settlement,fx-rates}`, `/expenses/:id[/revisions]`). If a request fails because the network is unavailable, the client returns the saved copy instead and records its `savedAt`, which drives the banner. Every screen gets offline support with no screen-specific code.
- `offline/prefetch.ts`: when *My trips* loads online, each active trip's four main responses are downloaded in the background (at most every 10 minutes), so trips not opened recently still work offline.
- The signed-in user's **profile** (no secrets) is kept as `chickaa.user.last` in localStorage, so the app can open into offline mode. The session is re-checked with the server when the connection returns.
- **Isolation:** the database is deleted on logout, when the server says the session is gone, or when a different user signs in on the device.

### 4.3 What the user sees offline
- A persistent banner: **"Offline · view only · Last updated 3:42 pm (2 h ago)"**, per trip, using `syncInfo.lastUpdatedAt`.
- Add expense, edit, delete, invite, join, mark sent, confirm, dispute, complete trip: **disabled** with a tooltip "Needs a connection".
- A trip never opened on this phone shows "Not downloaded yet. Connect once to view it offline."
- When the connection returns, the banner disappears, data refreshes and the buttons re-enable.

### 4.4 Online writes on flaky travel networks
Hotel and roaming connections often drop the **response** after the server has already saved the request. To stop double-tapping or retries from creating duplicate expenses:
1. The Add Expense form gets a **`clientId` (UUIDv7)** when it opens.
2. `POST /api/v1/trips/:tripId/expenses` sends `clientId` plus an `Idempotency-Key: <clientId>` header.
3. `UNIQUE (trip_id, client_id)` on the server: a repeat with the same payload returns the original expense (`200`), and a different payload with the same id returns `409`.
4. If the request fails with no response, the app keeps the form filled in memory and shows **"Not sure it saved. Tap to retry"**. Retrying is safe because of step 3.
5. Nothing is ever queued in IndexedDB. If the user closes the app, the unsaved form is gone, and that's understood because the button never said "saved".

Settlement actions (`sent`, `confirm`, …) are idempotent state transitions, so retrying them is also safe.

### 4.5 Concurrent edits (online)
- Every expense has an integer `version`. Edit/delete sends `If-Match: <version>`.
- If someone else changed it first, the server returns `409` with the current copy. The UI shows *"Alice changed this expense a moment ago"* with their version vs yours, so you can re-apply or discard. **Nothing is silently overwritten.**

## 5. Database schema (PostgreSQL, Drizzle)

All money is `BIGINT` **minor units**. Rates are `NUMERIC(24,12)`. Currencies are `CHAR(3)` ISO 4217. IDs are UUID.

```
users
  id PK, username CITEXT UNIQUE, password_hash, display_name,
  recovery_code_hash, created_at, updated_at

sessions
  id PK, user_id FK→users, token_hash UNIQUE, created_at, last_seen_at,
  expires_at, revoked_at, user_agent
  INDEX (user_id)

rate_limits                      -- login/recovery throttling without Redis
  key PK (e.g. 'login:ip:1.2.3.4', 'login:user:alice'), window_start, count

trips
  id PK, name, description, base_currency CHAR(3), start_date, end_date,
  created_by FK→users, status ENUM(active, completed, archived),
  completed_at, version INT, created_at, updated_at

trip_members
  id PK, trip_id FK, user_id FK, role ENUM(owner, member), joined_at, left_at
  UNIQUE (trip_id, user_id)

invitations
  id PK, trip_id FK, token_hash UNIQUE, created_by FK, expires_at NULL,
  max_uses NULL, usage_count INT DEFAULT 0, revoked_at NULL, created_at
  INDEX (trip_id)

trip_fx_rates                    -- optional trip-fixed rate per currency
  trip_id FK, currency CHAR(3), rate NUMERIC(24,12), set_by FK, set_at
  PK (trip_id, currency)

fx_rate_cache                    -- daily API rates
  base CHAR(3), quote CHAR(3), rate_date DATE, rate NUMERIC(24,12), fetched_at
  PK (base, quote, rate_date)

expenses
  id PK, trip_id FK, client_id UUID, description, notes,
  original_amount BIGINT CHECK (> 0), original_currency CHAR(3),
  base_currency CHAR(3), exchange_rate NUMERIC(24,12) CHECK (> 0),
  rate_source ENUM(same_currency, api, trip_fixed, manual),
  rate_date DATE, base_amount BIGINT CHECK (> 0),
  split_type ENUM(equal, exact, percentage, shares),
  expense_date DATE, created_by FK, version INT, payload_hash,
  deleted_at NULL, deleted_by NULL, created_at, updated_at
  UNIQUE (trip_id, client_id)
  INDEX (trip_id, deleted_at, expense_date)

expense_payers
  expense_id FK, user_id FK, amount_original BIGINT, amount_base BIGINT
  PK (expense_id, user_id)

expense_splits
  expense_id FK, user_id FK,
  share_original BIGINT, share_base BIGINT,
  input_percentage_bp INT NULL,   -- basis points, 10000 = 100%
  input_shares INT NULL,
  input_amount BIGINT NULL
  PK (expense_id, user_id)

expense_revisions               -- immutable audit trail
  id PK, expense_id FK, version INT, action ENUM(create, update, delete),
  snapshot JSONB, actor_user_id FK, created_at
  UNIQUE (expense_id, version)

settlement_plans
  id PK, trip_id FK, version INT, algorithm ENUM(exact_dp, heuristic),
  is_proven_optimal BOOL, transfer_count INT, balances_snapshot JSONB,
  created_by FK, created_at, superseded_at NULL
  UNIQUE (trip_id, version)

settlements
  id PK, plan_id FK, trip_id FK, from_user_id FK, to_user_id FK,
  amount BIGINT CHECK (> 0), currency CHAR(3),
  status ENUM(pending, sent, confirmed, disputed, cancelled),
  version INT, created_at, updated_at
  CHECK (from_user_id <> to_user_id)
  INDEX (trip_id, status)

settlement_events
  id PK, settlement_id FK, actor_user_id FK, from_status, to_status,
  note NULL, created_at
```

Notes:
- The spec's `ExpenseSyncRecords` table isn't needed: `UNIQUE (trip_id, client_id)` + `payload_hash` give idempotency directly.
- Edits create a new `expense_revisions` row and bump `version`. Deletes are soft (`deleted_at`). History is never destroyed.
- Every write that affects money runs in a transaction that first takes `SELECT … FOR UPDATE` on the trip row. That serialises it against completing the trip or generating a plan.

---

## 6. API specification (`/api/v1`, JSON, cookie session)

All mutating requests require same-origin `Origin` header + `X-Requested-With: chickaa` (CSRF defence on top of SameSite).

**Auth**
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register` | `{username, password, displayName}` → sets session, returns **one-time recovery code** |
| POST | `/auth/login` | rate-limited per IP and per username |
| POST | `/auth/logout` | revokes session |
| GET | `/auth/session` | `{user \| null}`: never 401, called on app start |
| GET / PATCH | `/auth/me` | profile (display name) |
| PUT / DELETE | `/auth/me/avatar` | profile photo: raw JPEG/WebP ≤ 24 KB, already shrunk to 128×128 in the browser; checked by magic bytes |
| GET | `/users/:id/avatar?v=N` | only to yourself and people you share a trip with; versioned URL → `private, immutable` caching |
| POST | `/auth/recover` | `{username, recoveryCode, newPassword}` → new session + **new** recovery code |
| POST | `/auth/recovery-code` | regenerate (requires password) |
| POST | `/auth/password` | change password |

**Trips & members**
| Method | Path | Notes |
|---|---|---|
| GET | `/trips` | mine, grouped by status |
| POST | `/trips` | creator becomes owner |
| GET | `/trips/:id` | incl. members |
| PATCH | `/trips/:id` | owner; base currency locked once any expense exists |
| POST | `/trips/:id/complete` | owner; locks expenses, generates settlement plan |
| POST | `/trips/:id/reopen` | owner; only if no transfer is `sent`; supersedes pending transfers |
| POST | `/trips/:id/archive` | owner |
| DELETE | `/trips/:id` | owner; body `{confirmName}`; **only when every balance is exactly 0** and no transfer is sent/disputed. Soft delete: hidden for everyone, invite links revoked, records kept |
| PUT | `/trips/:id/fx-rates/:currency` | owner; set trip-fixed rate |

**Invitations**
| Method | Path | Notes |
|---|---|---|
| GET | `/trips/:id/invitations` | owner |
| POST | `/trips/:id/invitations` | `{expiresAt?, maxUses?}` → URL with raw token (shown once; DB stores hash) |
| DELETE | `/invitations/:id` | revoke |
| GET | `/invites/:token` | public preview: trip name, owner display name, member count, valid? |
| POST | `/invites/:token/join` | logged in; idempotent if already a member |

**Expenses**
| Method | Path | Notes |
|---|---|---|
| GET | `/trips/:id/expenses` | |
| POST | `/trips/:id/expenses` | idempotent by `clientId` (§4.3) |
| GET | `/expenses/:id` | |
| | | Edit/delete: the expense's creator or the trip owner. Editing without changing currency/date/rate type keeps the original rate |
| PUT | `/expenses/:id` | `If-Match: version` |
| DELETE | `/expenses/:id` | `If-Match: version`, soft delete |
| GET | `/expenses/:id/revisions` | audit trail |
| GET | `/trips/:id/fx-rate?currency=THB&date=…` | suggested rate: trip-fixed if set, else Frankfurter daily rate (cached in DB forever) |
| GET / PUT / DELETE | `/trips/:id/fx-rates[/:currency]` | trip-fixed rates (owner sets) |

**Balances & settlement**
| Method | Path | Notes |
|---|---|---|
| GET | `/trips/:id/balances` | per member: paid, share, transfers in/out, net |
| GET | `/trips/:id/settlement` | current plan + statuses + progress |
| POST | `/settlements/:id/sent` | debtor only |
| POST | `/settlements/:id/confirm` | **creditor only** |
| POST | `/settlements/:id/dispute` | creditor only, optional note |
| POST | `/settlements/:id/cancel` | owner (e.g. settled in cash another way, then plan regenerates) |

Errors use a consistent shape: `{ error: { code, message, details? } }`. Codes include `VALIDATION`, `CONFLICT`, `NOT_MEMBER`, `TRIP_LOCKED`, `RATE_LIMITED`.

---

## 7. Auth design

- Argon2id (memory ≈ 19 MiB, t=2, p=1, the OWASP minimum) via `hash-wasm` (WebAssembly, so the bundled server needs no native modules).
- Session token: 32 random bytes, sent as an httpOnly cookie (`__Host-chickaa_session` in production), stored **hashed** (SHA-256) in `sessions`. 90-day sliding expiry, because re-logging into an installed PWA is painful.
- Recovery code: 16 random chars in groups (`XXXX-XXXX-XXXX-XXXX`), shown once at registration with a "copy / I've saved it" step, Argon2id-hashed. Using it rotates it and revokes all other sessions.
- Rate limit: 5 failed logins / 15 min per username, 20 / 15 min per IP, stored in Postgres.
- Usernames are case-insensitive (CITEXT), 3–24 chars `[a-z0-9_.]`.

---

## 8. Financial engine (`packages/core`)

### 8.1 Money & currencies
- `Money = { minor: bigint, currency: 'SGD' | ... }`. There's an explicit currency table with decimals (SGD/MYR/USD/EUR/THB/CNY = 2; JPY/KRW/IDR/VND = 0).
- Float `number` is **never** used for amounts. Lint rule + tests guard the core package.

### 8.2 Conversion (one rate per expense)
1. `baseTotal = roundHalfEven(originalTotal × rate × 10^(baseDecimals − originalDecimals))`, computed exactly with bigint rationals.
2. Payers' and splits' base amounts are **not** converted one by one, because that causes cent drift. Instead `baseTotal` is **allocated** in proportion to their original amounts using the *largest remainder method*.
3. Result: `Σ payers_base = Σ splits_base = baseTotal` **exactly**, every time.

### 8.3 Split methods (all produce integer `share_original` that sum exactly to the total)
| Type | Input | Allocation |
|---|---|---|
| Equal | participants | `total / n`, remainder units handed out one each |
| Exact | amount per person | must sum to total, otherwise reject |
| Percentage | basis points per person (2-dp %) | must sum to 10000; largest remainder |
| Shares | positive integer weights | largest remainder |

**Deterministic tie-break** for leftover cents: largest fractional remainder first; ties are handed out in member order starting at position `seed mod n`, where `seed = seedFrom(clientId)` (FNV-1a), so the odd cent rotates between expenses instead of always going to the first member (test report run 3, F2). Identical input and seed always give identical output on client and server. On edit, if seed 0 (the pre-v1.8 rule) reproduces the stored lines, it's kept, so money-neutral edits never move a cent.

### 8.4 Ledger & balances
```
net(u) = Σ paid_base(u) − Σ share_base(u)                   over non-deleted expenses
       + Σ confirmed transfers sent by u − Σ confirmed transfers received by u
```
- Invariant checked on every write and every read in tests: `Σ net(u) = 0`.
- Settled-in-app transfers count only when **confirmed**. So when everything is confirmed, every net is exactly 0 (acceptance step 22).

---

## 9. Exact minimum-transfer settlement

### 9.1 The maths
Let the non-zero balances be `b₁…bₙ` (integers, Σ = 0).
Any settlement forms a graph. Each connected component must itself sum to zero, and a component of size *s* needs at least *s − 1* transfers.
So **minimum transfers = n − k**, where *k* is the **largest number of disjoint zero-sum groups** the people can be partitioned into.
Each zero-sum group of size *s* can always be settled in exactly *s − 1* transfers.

### 9.2 Algorithm: subset DP, O(2ⁿ · n) time, O(2ⁿ) memory
```
sum[mask]  = Σ b_i for i in mask                  (built incrementally, O(2ⁿ))
dp[0] = 0
dp[mask] = max_{i ∈ mask} dp[mask \ {i}]  +  (sum[mask] == 0 ? 1 : 0)
k = dp[full];  minTransfers = n − k
```
- **Reconstruct groups:** walk back from `full`, always removing the *lowest-index* element that keeps the optimum (deterministic). Each time the remaining mask sums to zero, the removed elements since the last cut form one group.
- **Inside each group:** sort creditors and debtors by amount desc, then user id. Two-pointer match → exactly *s − 1* transfers. It can't be fewer, otherwise the group would split into smaller zero-sum groups, contradicting maximal *k*.
- Each debtor pays exactly what they owe, each creditor receives exactly what they're owed, and everything is in the base currency.

### 9.3 Supported sizes & fallback
| Non-zero balances *n* | Method | Cost (approx.) | Label in UI |
|---|---|---|---|
| ≤ 20 | Exact DP | ~2×10⁷ steps, well under 1s; 1M-entry typed arrays | **"Minimum possible: X transfers"** |
| > 20 | Heuristic: cancel equal-and-opposite pairs → search small zero-sum groups (size ≤ 4) → greedy for the rest | fast | **"X transfers (efficient, not proven minimal)"** |

People with a zero balance don't count toward *n*, so a 25-person trip can still be exact.
The plan records `algorithm` and `is_proven_optimal`, and the UI **never** claims optimality unless `exact_dp` ran.

### 9.4 Tests
- Brute force (try every partition) vs DP on thousands of random small cases (fast-check): same `k`.
- Greedy counterexamples found automatically by the property test and frozen as fixtures.
- Invariants on every plan: amounts > 0, no self-transfers, every balance reaches 0, transfer count = n − k.
- Performance: n = 20 under 1s in CI.

### 9.5 Settlement lifecycle
- **Complete trip** → expenses locked → plan v1 generated from current nets.
- Transfer states: `pending → sent` (debtor) `→ confirmed` (creditor, terminal); the creditor may also confirm straight from `pending` (e.g. paid in cash). `sent → disputed` (creditor, optional note) `→ sent` (debtor re-marks); `pending/disputed → cancelled` (owner). Repeating an action is a no-op. Endpoints: `POST /settlements/:id/{sent,confirm,dispute,cancel}`, `GET /settlements/:id/events`; `GET /trips/:id/settlement`, `POST /trips/:id/{complete,reopen}`.
- Progress: "3 of 5 transfers confirmed". **Fully settled** = every non-cancelled transfer in the current plan is confirmed **and** every net balance is 0. Generating a plan alone never counts as settled.
- **Reopen** (owner): blocked while any transfer is `sent`. Pending transfers are superseded. Confirmed ones stay and count in the ledger. Completing again creates plan v2 from what's left to settle.

---

## 10. Contradictions & risky requirements found in the spec

1. **"Unequal" vs "Exact amount" split** describe the same thing. They're merged (§0).
2. **Multi-payer currencies**: the spec's `ExpensePayers.currency` column implies payers could use different currencies on one expense. That's complex and rare, so it's simplified to the expense's currency (§0).
3. **"Installable via Safari" + "invite link joins the trip"**: on iOS the link always opens in Safari, which has storage separate from the installed app. Handled with the Paste-invite flow (§3.5), but the acceptance scenario will involve logging in twice on iOS. That's a platform limit.
4. **Offline expense recording** (SPEC §3.4/§15) is dropped by decision D2, which also removes the offline-FX and sync-conflict problems.
5. **"Sync when connectivity returns" on iOS**: there's no background refresh, so the read-only cache refreshes when the app is opened or foregrounded (§3.5).
6. **"Edit expenses" + "complete trip"**: the spec is silent on editing after completion. Completing locks expenses and reopening is explicit (§9.5).
7. **Member removal** isn't specified, but "history intact" is required. No removal once involved (§0).
8. **Exact optimality is exponential.** Exact up to 20 non-zero balances, labelled heuristic above that (§9.3).
9. **"Test on installed iOS PWA"**: this can't be automated in CI. Playwright WebKit covers the engine. Real-device runs use a manual checklist in `docs/TESTING.md`.
10. **IDR / JPY decimals**: 0 decimals is chosen for practicality (§0).
11. **Changing base currency** after expenses exist would silently re-value history, so it's locked once the first expense exists.

---

## 11. Milestones

Each phase ends with something runnable and deployed to a staging URL.

| Phase | Deliverable | Exit check |
|---|---|---|
| **1. Foundation + PWA shell** ✅ | Monorepo, Vite/React/Tailwind, Hono, Postgres/Drizzle, brand lockup, manifest, icons, iOS splash, SW + update toast, install prompts, CSP, Docker, CI | **Installable on iPhone & Android, opens offline, update toast works**. Chrome reports zero installability errors (Playwright) |
| **2. Auth & trips** ✅ | Register/login/recovery, sessions, rate-limit, trips, members, invites (link, QR, share sheet, revoke, expiry, limits), join flow incl. paste-invite | e2e: Alice creates trip, Bob joins via link |
| **3. Financial core (tests first)** ✅ | `packages/core`: money, currencies, allocation, splits, FX conversion, ledger; full unit + property tests | Coverage gate: 100% lines/functions, ≥95% branches (CI fails below) |
| **4. Expenses** ✅ | Add/edit/delete, all splits, multi-payer, multi-currency, Frankfurter + trip-fixed + manual rates, revisions, balances screen | Ledger reconciles to 0 across random e2e data |
| **5. Settlement optimiser** ✅ | Exact DP + fallback, plan generation on complete, Settle Up UI | Optimality property tests green; n=20 < 1s |
| **6. Settlement tracking** ✅ | Sent/confirm/dispute/cancel, events, progress, reopen, final summary | Acceptance steps 15–24 pass |
| **7. Offline viewing** ✅ | Per-user IndexedDB response cache, offline banner with last-updated time, disabled actions, idempotent retry UX, logout isolation, storage persist | Playwright offline suite: load trip → go offline → reload installed app → data + "last updated" shown, all writes disabled; flaky-network retry creates exactly one expense |
| **8. Polish & ship** ✅ (real-phone checklist pending) | Mobile UI refinement, a11y pass, security + financial review, real-device checklist, prod deploy, README/DEPLOY docs | Full acceptance scenario on a real iPhone + Android |

(The PWA shell is built in phase 1 as the spec requires. Screens read from the local cache from day one, so adding offline viewing in phase 7 doesn't need a rewrite.)

---

## 12. Admin (v1.1.0)

- `users.is_admin`. Only the reserved ID **`admin`** (`ADMIN_USERNAME` in `@chickaa/core`) can have it, and registering it requires `adminSetupCode` to match the server's `ADMIN_SETUP_CODE` (SHA-256 + `timingSafeEqual`; rate-limited 5/h per IP). If the variable is unset, `admin` can't be created.
- **Reserved IDs** (`isReservedUsername`, shared by client and server): every reading of the ID (leet digits → letters or dropped, separators removed, repeated letters collapsed) is checked for blocked words anywhere (admin, administrator, sysadmin, moderator, chickaa…); short words (adm, root, sudo, system, mod, staff, support, owner, team…) only as the whole ID, a part between separators/digits, or joined to a role word (rootuser); and the whole ID within one edit or swap of "admin" (plus `adnim`), two of "administrator", one of "moderator". Allowed: badminton, amin, armin, and names like benjamin/jasmine/yasmin (v1.8, test report run 3, F3).
- **Read access** (`viewAccess`): members as usual; the admin gets role `viewer` on any trip (including deleted ones) for every GET. Every write still goes through `membership()`, so the admin can't change trips they're not in.
- `GET /api/v1/admin/trips` (404 for non-admins): all trips with owner, member/expense counts, total and a **tag**, by precedence: `deleted` → `ended` (finished, no open transfers) → `pending_settlement` → `needs_finishing` (end date < today in `TZ_TRIPS`, default Asia/Singapore) → `ongoing` (within dates or ≥ 1 expense) → `active`.
- `GET /api/v1/admin/users` (v1.2.0, 404 for non-admins): every user (oldest first) with `lastSeenAt` (latest session use) and their trips from `trip_members` (role owner/member, `left`), each with the same tag, newest trip first. No password, recovery or avatar data is returned.
- `DELETE /api/v1/admin/trips/:id` (v1.3.0) with `{confirmName}`: hard-deletes the trip and every row under it in one transaction (settlement events → settlements → plans → expense revisions/payers/splits → expenses → trip FX rates → invitations → members → trip). Works in any state; logged.
- Settlement: owner action `POST /settlements/:id/settle-outside` (from pending/sent/disputed, optional note) sets `confirmed` + `settled_outside`; it replaces "cancel". The recipient may confirm from `disputed`. `GET /trips/:id/settlement` also returns `earlier`: confirmed transfers from superseded plans. Transfers keep a `position` for stable order.
- **One-time data reset:** migration `0005_wipe_all_data` truncates every table except the FX cache. Drizzle records it, so it runs once.

## 12a. Expense categories (v1.3.0)

- `expenses.category` text, default `other`, values `EXPENSE_CATEGORIES` in `@chickaa/core` (validated by zod; unknown stored values read as `other`). Migration `0007_expense_category`.
- `suggestCategory(description)` in core: keyword lists per category (English, Singlish, Chinese); the keyword appearing earliest wins, whole words for Latin text. The form uses it until the user picks a category.
- Filtering is client-side on the Expenses list (`?category=`).

## 12b. Supporter + referrals (v1.4.0)

- `users.supporter_until`, `supporter_lifetime`, `referral_code` (unique, 8 chars without 0/O/1/I/L, made on first `GET /auth/me/referral`), `referred_by`. Migration `0008_supporter_referrals`.
- `User.supporter = { active, lifetime, until }` on every user response; active = lifetime or `until > now`.
- `POST /auth/register` with `referralCode`: in one transaction the new user gets `now() + 1 month` and `referred_by`; the referrer gets +1 month from `max(now, until)`, capped at now + 12 months (lifetime untouched). Unknown codes are ignored.
- Web: `/r/:code` stores the code in localStorage for 30 days and opens sign-up, which sends it.
- Admin: `POST /admin/users/:id/supporter {action: month|lifetime|remove}`; `/admin/users` includes supporter, `referredBy`, `invited`.
- **PayNow (v1.5.0):** `PAYNOW_QR_PAYLOAD` (validated: EMV fields, SG.PAYNOW, CRC-16/CCITT-FALSE) holds the owner's static QR text. `GET /supporter/paynow` adds tag 62.01 = `CHICKAA-<referral code>` and recomputes the CRC (`withPayNowReference` in core), so the bank record carries the reference. The web draws the QR locally. Matching is manual (Telegram + admin Lifetime button); a gateway (Stripe/HitPay PayNow webhook) can automate it later.
- Extras check `user.supporter.active`.

## 12c. Disabled accounts (v1.6.0)

- `users.disabled_at`, `disabled_note` (migration `0009_user_disabled`); `User.disabled`, `Member.disabled`.
- A middleware after `loadSession` refuses every non-GET request from a disabled user (except log out) with `403 ACCOUNT_DISABLED`; `/auth/recover` refuses them too. Login works, so they can view.
- `POST /admin/users/:id/disable {note?}`: refused for the admin and while `tripBalances` shows a non-zero net for them in any non-deleted trip they're in (`409 OUTSTANDING`, listing trips). `POST /admin/users/:id/enable` undoes it.
- Reopen is refused while an active member is disabled (`409 MEMBER_DISABLED`, names them); creating or editing an expense that includes a disabled person is refused the same way.
- Web: red banner on every screen; `needsNetwork` buttons/links are greyed out for disabled accounts; admin Users has Active / Disabled folders.

## 12d. Run 3 hardening (v1.8.0)

- **Client IP** (`clientIp`): `cf-connecting-ip` when `config.trustCloudflare` (automatic when `RENDER=true`, or `TRUST_CLOUDFLARE=true|false`), else the last `x-forwarded-for` hop. `true-client-ip` is never read.
- **Settled another way** (`settle-outside`): owner = recipient → `confirmed`; otherwise → `sent` with `settled_outside=true`, `settled_outside_by=owner`, and the recipient confirms (label kept) or disputes (flag cleared). Migration `0010_settled_outside_by`.
- **Disabled people**: add/edit/delete compare each person's net effect of the expense (paid − share, base) before and after; if a disabled person's changes → `409 MEMBER_DISABLED`.
- **Typed rates**: expenses refuse > 10× off the published rate for the date unless `rate.confirmed` (then > 100×); trip fixed rates > 100×.
- **Text**: `stripInvisible` removes Unicode Cf characters except ZWNJ/ZWJ and emoji tag characters, before trim/length checks.
- **Trip tag** (`tripTag` in core) is shared by Admin and the trip screen.

## 12e. New-trip flood guard (v1.9.0)

- `POST /trips` (non-admin) takes `pg_advisory_xact_lock(hashtext('new-trip:'+userId))`, then counts the user's trips (deleted included) created after `greatest(now() − 24 h, trips_blocked_until)` via index `trips_created_by_idx`. ≥ 5 in the last 10 minutes (`TRIP_BURST`) or ≥ 20 in 24 h (`TRIP_DAILY`) → `trips_blocked_until = now() + 24 h`, `trips_blocked_reason`, committed, then `429 TRIPS_PAUSED` with `details.until`. While paused, `POST /trips` returns the same error; nothing else is affected.
- `POST /admin/users/:id/unblock-trips` sets `trips_blocked_until = now()` (lifted; counting restarts). Migration `0011_trip_flood_guard`.

## 12f. Supporter extras, referrals, conditional GETs, FX precision (v1.10.0)

- **Recap and export** are built in the browser from data the trip screen already loads (`lib/tripStats.ts`): no new endpoints. CSV has a BOM (Excel + CJK), CRLF, quoting and a `'` prefix against formula injection; files go through `navigator.share({files})` when available, else a download. The PDF is the page's own print layout (`print:` styles hide the app chrome) and the browser's Save as PDF. Gated in the UI by `isSupporter`; the data is the user's own.
- **Receipts:** table `expense_receipts` (one per expense, bytea ≤ 300 KB, JPEG/WebP checked by magic bytes) and `expenses.receipt_version` (cache-busting URL, bumps `updated_at`, not `version`). `PUT/DELETE /expenses/:id/receipt` (editor of the expense; PUT also needs an active Supporter; 60/h), `GET` for anyone who can view the expense (immutable private cache). Its own 300 KB body limit; everything else stays at 64 KB. Admin hard delete removes them. Migration `0013_receipts`.
- **Early access:** `EARLY_ACCESS` in `lib/supporter.ts` (feature → date it opens to everyone); `canUseFeature`. The receiptScan preview stays limited to Supporters until a date is set.
- **Invite a friend:** sign-up only records `referred_by`; `grantReferralReward` runs in the expense-create transaction and gives both months once (`referral_rewarded_at`), when the creator was referred and the trip has ≥ 2 members. Migration `0012` back-fills `referral_rewarded_at` for people rewarded under the old rule.
- **Conditional GETs:** Hono `etag()` on the API (SHA-1 of the body); `GET /trips/:id/expenses` uses a cheap version tag (count, Σversion, max(updated_at) of all the trip's expenses) checked before loading anything. The web client stores the tag with its per-user IndexedDB copy, sends `If-None-Match`, and serves the copy on 304. Responses stay `no-store` (nothing in the HTTP cache).
- **FX precision:** if Frankfurter's rate has < 5 significant digits, the reverse rate for the same day is fetched; if it's more precise, its exact inverse is used (`invertLiteral`).

## 12g. Budget, scans and reports

Migration 0014 adds a nullable trip budget in base-currency minor units. Owner settings update it. Spending is derived from the ledger. Reminders use the device share sheet or clipboard and never modify transfers.

The web build copies the OCR worker, WebAssembly core and language files locally. These are excluded from precaching. Only the worker response permits WebAssembly compilation. Photos stay on the device unless the user explicitly requests an attachment. Text recognition and item assignments are transient. Saving uses the existing expense and exact split APIs. PDF pages are rendered locally using canvas and pdf-lib for platform font support.

## 13. Known limitations

- **Free hosting sleeps** after 15 idle minutes (Render free). The app wakes it on open and shows "Waking up the server…"; the cron pinger keeps it awake.
- **Exchange-rate precision:** Frankfurter publishes about 5 significant digits (as the central banks do), so a rate is good to roughly ±0.005%; cut-short values are repaired from the reverse rate (v1.10).
- **Receipt storage:** photos live in the database (~200 KB each); the free 0.5 GB holds roughly 2,000. Move them to object storage (e.g. Cloudflare R2) if that's ever close.
- **iOS:** the installed app and Safari keep separate logins and storage; invite links open in Safari. There's no background sync.
- **Offline is read-only** by decision (D2). A trip never opened or prefetched on the device can't be viewed offline.
- **Exact settlement** is proven minimal for up to 20 people with a non-zero balance; larger groups get a labelled heuristic.
- **Real-device testing** (iPhone/Android, installed) is a manual checklist ([TESTING.md](TESTING.md)); CI runs Chromium only.
