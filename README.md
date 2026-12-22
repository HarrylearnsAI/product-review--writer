# Review Writer

Turn any product link (Amazon, Flipkart, Meesho or most other stores) into a
4–5 line buyer review that sounds like a real shopper — grounded in the actual
listing, adapted to existing buyer reviews, optionally blended with your own
take, and streamed word by word.

Everything sensitive stays on the server: Gemini and Bright Data keys plus
PostgreSQL live only in `packages/server` / `.env`. The browser bundle (and the
Cordova WebView) never receive them.

```
packages/
  server/   Express 5 API (REST + SSE), Bright Data scrapers, Gemini client, PostgreSQL layer
  web/      React 19 + Vite 6 SPA (served by Express in production)
  cordova/  Thin Android/iOS wrapper that loads the hosted web app (outside npm workspaces)
```

---

## Features

- **Scrape once, reuse raw data** — listing details (name, price + currency,
  description, images, rating, features, existing buyer reviews) come from Bright
  Data datasets with a generic Fetch API fallback. Raw payloads are stored
  separately from normalized fields, so parser/prompt changes never need a paid
  re-scrape.
- **A review that reads human** — exactly 4–5 sentences, one per line, in a
  natural / friendly / concise voice, matched to the listing's existing buyer
  reviews and grounded in the scraped data. No invented specs, star ratings or
  "verified purchase" claims.
- **Optional "Your take" box** — type up to 600 characters of your own
  impression; the model blends that sentiment and wording into the review as a
  personal opinion, and the note is stored alongside the review in history.
- **Live word-by-word streaming** — Server-Sent Events with a blinking caret,
  Stop button, Regenerate, copy, and save-to-favorites.
- **Searchable history** — every completed review is persisted in PostgreSQL
  (`review_history`) and searchable by product, review text, note or URL, with a
  favorites filter and cursor pagination. Click any entry to inspect the full
  review, your note, the product snapshot and the existing buyer reviews.
- **Responsive three-zone UI** — left nav rail, center studio, right history
  panel on desktop; icon rail + slide-in history drawer on tablets; bottom tab
  bar and mobile header on phones and in the Cordova shell.
- **Zero-setup database** — an embedded PostgreSQL cluster starts automatically
  on first run (data under `packages/server/.pgdata`). Set `DATABASE_URL` to use
  your own PostgreSQL instead.

---

## Quick start

Requirements: **Node.js 22+** (npm workspaces). No separate PostgreSQL is needed
unless you set `DATABASE_URL`.

```bash
# 1. Install dependencies
npm install

# 2. Configure server-side secrets
cp .env.example .env
#    edit .env -> GEMINI_API_KEY=..., BRIGHT_DATA_API_KEY=...

# 3a. Development (API on :8787 with auto-reload, Vite UI on :5173 with /api proxy)
npm run dev
#    open http://localhost:5173

# 3b. Production-style single server (Express serves the built SPA on :8787)
npm run build
npm start
#    open http://localhost:8787
```

Other useful scripts (run from the repository root):

| Script | What it does |
| --- | --- |
| `npm run dev` | Runs server (`tsx watch`, port 8787) and Vite dev server (port 5173) together. |
| `npm run build` | Type-checks and builds the web SPA (`packages/web/dist`), then compiles the server (`packages/server/dist`). |
| `npm start` | Runs the compiled server (`node packages/server/dist/index.js`). |
| `npm run typecheck` | Type-checks server and web packages without emitting. |
| `npm run dev:server` / `npm run dev:web` | Run just one side. |

First boot runs the SQL migrations in `packages/server/migrations/` and seeds
the `marketplaces` table. The embedded PostgreSQL cluster listens only on
`127.0.0.1:54329` (override with `EMBEDDED_PG_PORT`). To start from a clean
database, stop the server and delete `packages/server/.pgdata`.

---

## Environment variables

All variables are read by the server from the repository-root `.env` (or
`packages/server/.env`; existing environment variables win). `packages/web` only
uses the optional Vite build-time variable below.

| Variable | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | — (required) | Gemini API key. Sent via the `x-goog-api-key` header, never in a URL. |
| `BRIGHT_DATA_API_KEY` | — (required for scraping) | Bright Data API token for the Scraper API datasets. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model id. |
| `GEMINI_TEMPERATURE` | `0.7` | Clamped to `0.5–0.8`. |
| `GEMINI_MAX_OUTPUT_TOKENS` | `350` | Clamped to `120–400` (guardrail around ~350 output tokens). |
| `GEMINI_THINKING_LEVEL` | `MINIMAL` | Thinking level sent as `thinkingConfig.thinkingLevel`. Keep `MINIMAL`: with `LOW`, hidden thinking tokens consumed almost the whole 350-token budget and truncated the review. Don't add other thinking knobs (`thinkingBudget` is rejected alongside it by this model). |
| `PORT` / `HOST` | `8787` / `0.0.0.0` | Express listen address. |
| `DATABASE_URL` | — | External PostgreSQL connection string. When set, embedded PostgreSQL is not started. |
| `EMBEDDED_PG_PORT` / `EMBEDDED_PG_DIR` | `54329` / `packages/server/.pgdata` | Embedded cluster port and data directory. |
| `SNAPSHOT_TTL_HOURS` | `24` | How long a successful scrape snapshot is served from cache. |
| `BRIGHT_DATA_SYNC_TIMEOUT_MS` | `95000` | Sync window for Bright Data's `200` fast path before falling back to polling. |
| `BRIGHT_DATA_POLL_TIMEOUT_MS` / `BRIGHT_DATA_POLL_INTERVAL_MS` | `180000` / `4000` | Snapshot polling limits when Bright Data answers `202`. |
| `REVIEWS_SYNC_TIMEOUT_MS` / `REVIEWS_POLL_TIMEOUT_MS` | `65000` / `12000` | Tighter limits for the slow buyer-review datasets. If they run over, the scrape keeps going with embedded quotes / listing data and records a non-fatal warning. |
| `MAX_SCRAPE_CONCURRENCY` | `2` | Clamped `1–8`; bounds concurrent Bright Data scrapes. |
| `MAX_REVIEWS_FOR_PROMPT` | `10` | Clamped `3–20`; max existing reviews sent to Gemini. |
| `MAX_REVIEWS_STORED` | `24` | Clamped `3–60`; max existing reviews kept per product. |
| `BRIGHT_DATA_ZONE` | `ecommerce_scrapper` | Reported in config/health metadata. |
| `VITE_API_BASE` (web build) | empty | Only needed when the UI is hosted on a different origin than the API (e.g. `https://api.example.com`). Same-origin setups leave it empty. |

`.env` is git-ignored. Never put keys in `VITE_*` variables — those are inlined
into the client bundle.

---

## How it works

### 1. Scraping (`POST /api/scrape`)

1. **URL parsing** (`packages/server/src/lib/url.ts`) strips tracking parameters,
   detects the marketplace from the hostname (Amazon, Flipkart, Meesho or
   `other`), extracts identity (e.g. Amazon ASIN, Flipkart pid/SKU) and computes
   a URL hash for caching.
2. **Cache** — a successful snapshot for the same URL hash younger than
   `SNAPSHOT_TTL_HOURS` is returned immediately with `cached: true`.
3. **Adapters** (`packages/server/src/scrapers/ingest.ts`):
   - **Amazon** → Bright Data *Amazon products* `gd_l7q7dkf244hwjntr0`.
     Real buyer quotes embedded in the product payload
     (`customers_say_topics[].example_quotes` + `top_review`) are the primary
     review source. If there are at least 4 of them, the slow/flaky *Amazon
     reviews* dataset `gd_le8e811kzy4ggddlq` is skipped entirely. With fewer than
     4, it's called with `{url, max_reviews}` under the tighter reviews timeouts
     and merged with the embedded quotes. If the primary product dataset fails
     for a non-auth/non-rate-limit reason, the generic Fetch API adapter is used
     as a fallback.
   - **Flipkart** → Bright Data *Flipkart products* `gd_mljhtaoe2n284ux79e`, plus
     *Flipkart reviews* `gd_mj9jrgoy1f93j7k7cq` with `{url, sku, pid}` (reviews
     are best-effort; failures become warnings). Falls back to the generic
     adapter on primary failure.
   - **Meesho and every other store** → Bright Data *Fetch API*
     `gd_m6gjtfmeh43we6cqc`, which returns `ld_json`, `page_html`, `markdown`,
     `html2text` and `page_title`. `normalizeGenericPage` merges schema.org
     Product JSON-LD, OpenGraph/meta tags and the vendored, pinned reference
     extractor (`scrapers/github-pinned/reference-extractor.ts` — reviewed and
     committed code, nothing fetched at runtime). If a storefront's JSON-LD puts
     only the brand in `name`, the page title is used and trimmed of
     "Store | Collection" suffixes. Prices use the page's currency (defaults to
     INR when none is stated).
4. **Persistence** — within one transaction the server writes:
   - the raw payload and normalized output to `scraper_snapshots` (raw copies
     are kept separately for debugging/re-parsing),
   - the canonical product row in `products`,
   - a price/seller/availability record in `offers`,
   - the existing buyer reviews in `existing_reviews` (replaced on refresh).
5. Identical concurrent requests for the same URL are coalesced (`SingleFlight`),
   and each call is recorded in `scrape_jobs`.

`POST /api/scrape` responds synchronously with the product preview payload once
the scrape completes. A fresh Bright Data fetch typically takes well under a
minute for cached-free product datasets; when Bright Data answers `202` and has to
poll a snapshot, it can take up to the poll timeout (roughly 1–3 minutes).

### 2. Review generation (`POST /api/reviews/start` → `GET /api/reviews/stream/:jobId`)

1. `POST /api/reviews/start` validates `{productId, tone, userNote}` (note max
   600 characters; tones `natural | friendly | concise`) and creates a
   `review_jobs` row with status `queued`. It returns `{jobId}` immediately.
2. The browser opens `EventSource('/api/reviews/stream/:jobId')`. The server
   atomically claims the job, loads the product + up to 10 existing reviews,
   and builds the prompt (`packages/server/src/ai/prompt.ts`, version
   `v2-user-note`). The SSE response starts with a `meta` event.
3. `streamGeminiText` (`packages/server/src/ai/gemini.ts`) calls
   `streamGenerateContent?alt=sse` with:
   - `systemInstruction` = the review rules, `contents` = product data,
     existing buyer-review excerpts, the buyer's note, and the tone guide;
   - `generationConfig`: `temperature` 0.7, `topP` 0.95, `maxOutputTokens` 350,
     `thinkingConfig.thinkingLevel = MINIMAL`.
   - The API key is sent in the `x-goog-api-key` header.
   - Transient `429/500/502/503/504` responses are retried up to 3 times with
     backoff **before any tokens have been emitted**; a persistent 503 surfaces
     as `gemini_overloaded`. Thought parts and empty parts are skipped; text
     deltas are emitted as whitespace-terminated word chunks (`onWord`).
4. Each word chunk goes out as `event: token` / `data: {"t":"…"}`. Comment
   heartbeats are sent every 15 s.
5. On completion the server normalizes the output into 4–5 clean lines
   (`ai/finalize.ts`: strips markdown/quotes/bullets, splits or merges sentences
   without inventing content), saves a `review_history` row (including
   `user_note`, model, prompt version, usage and `job_id`) and marks the job
   `done` in one transaction, then emits `done` with the saved history id.
6. **Reconnects and refreshes**: if the job is already `done`, the stream
   endpoint replays the stored review word-by-word (≈18 ms per word) and finishes
   with `done` including `isFavorite` and `replayed: true`.
7. **Stop**: when the client closes the EventSource, the server aborts the Gemini
   request and marks the job `failed` ("Cancelled by client") — partial text is
   not saved to history. **Regenerate** simply starts a new job.
8. Errors after the stream has opened are sent as `event: error` with
   `{code, message}`; the connection is then closed.

**Prompt rules in short** (`SYSTEM_PROMPT`): exactly 4 or 5 lines, one sentence
per line, no markdown/numbering/emojis/quotes; every claim must come from the
product data or existing reviews; never invent specs, warranty, delivery, star
ratings or "verified purchase"; when existing reviews are mixed, lean on
consistent positives without pretending everyone loved it; the buyer's note is
first-hand opinion and anything unbacked must be phrased as a personal
impression; adapt vocabulary and rhythm to existing reviews without copying
sentences; stay encouraging and finish with a light nudge to buy.

### SSE event reference

| Event | Data | When |
| --- | --- | --- |
| `meta` | `{jobId, model, tone, promptVersion, userNote?, temperature, maxOutputTokens, thinkingLevel, topP, replay?}` | First event on every stream. |
| `token` | `{t: "word "}` | For each streamed word chunk. |
| `done` | `{historyId, reviewText, lineCount, tone, userNote, model, usage, finishReason?, promptVersion, createdAt, replayed, isFavorite?}` | Review finished (or replay finished). |
| `error` | `{code, message}` | Generation failed after the stream opened. |

---

## API reference

All endpoints return JSON unless noted. Errors use
`{ "error": { "code": "...", "message": "...", "details"?: ... } }`.
CORS is open (`*`) for `/api` since no cookies/credentials are used.

| Method & path | Body / query | Response |
| --- | --- | --- |
| `GET /api/health` | — | `{ok, db, pgMode, model, temperature, maxOutputTokens, thinkingLevel, promptMaxReviews, snapshotTtlHours, geminiConfigured, brightDataConfigured, brightDataZone, time}` |
| `GET /api/config` | — | Public config plus `userNoteMaxLength` (600) and `tones`. |
| `GET /api/marketplaces` | — | `{marketplaces: [{code, name, domains, adapter, notes, configured}]}` |
| `POST /api/scrape` | `{url}` | `{product, existingReviews, snapshotId, adapter, cached, jobId, scrapedAt, warnings}` |
| `GET /api/scrape/jobs/:id` | — | `{job: {id, url, canonicalUrl, marketplace, status, cached, snapshotId, productId, errorCode, error, createdAt, finishedAt}}` |
| `POST /api/reviews/start` | `{productId, tone?, userNote?}` | `201 {jobId, productId, tone, userNote}` |
| `GET /api/reviews/stream/:jobId` | — | `text/event-stream` (events above). `409 already_streaming` if the job is mid-flight. |
| `GET /api/history` | `q?`, `favorite?` (`true`/`false`/`1`/`0`), `limit?` (1–100, default 30), `cursor?` | `{items: HistoryItem[], nextCursor, total}` — newest first; `cursor` is the last seen id (`id < cursor`). `q` matches product name, review text, your note, or URL. |
| `GET /api/history/:id` | — | `{item, product, existingReviews, meta: {modelConfig, promptVersion, usage}}` |
| `PATCH /api/history/:id` | `{isFavorite: boolean}` | `{item}` |
| `DELETE /api/history/:id` | — | `204 No Content` |

`HistoryItem` fields: `id, productId, snapshotId, jobId, url, marketplace,
productName, productImage, priceAmount, currency, reviewText, lineCount, tone,
userNote, model, isFavorite, createdAt`.

In production (when `packages/web/dist/index.html` exists), Express also serves
the SPA at `/` with history-API fallback for any non-`/api` HTML request.

---

## Database schema

Migrations live in `packages/server/migrations/` and run automatically at boot.

| Table | Role |
| --- | --- |
| `marketplaces` | Seeded catalog of supported marketplaces (`amazon`, `flipkart`, `meesho`, `other`) with domains, adapter kind and notes. |
| `scraper_snapshots` | Raw Bright Data payload (`raw_payload`) **and** normalized product/reviews (`normalized`), adapter + dataset ids, duration, TTL (`expires_at`). Indexed by `url_hash`. |
| `products` | Canonical normalized product per `(marketplace_code, external_id)`: name, description, brand, category, features, images, rating, rating count, currency, latest snapshot. |
| `offers` | Price/currency/seller/availability history per product scrape. |
| `existing_reviews` | Normalized buyer reviews used for tone adaptation and prompt context. |
| `scrape_jobs` | Scrape audit trail (status, cache hit, snapshot/product ids, error). |
| `review_jobs` | Generation jobs: `product_id`, `tone`, `user_note`, status (`queued/streaming/done/failed`), `history_id`, error. |
| `review_history` | Saved reviews: product metadata snapshot, `review_text`, `line_count`, `tone`, `user_note`, `model`, `model_config`, `prompt_version`, `usage`, `is_favorite`, `created_at`. Search uses `ILIKE` (optionally accelerated by `pg_trgm` GIN indexes when the extension is available). |

---

## Web UI

`packages/web` is a React 19 + Vite 6 single-page app in plain CSS
(`src/styles.css`) with no UI framework.

- **Desktop (≥1120px)** — three zones in one grid (`240px | 1fr | 348px`):
  1. **Left rail**: brand, Home / Saved / Marketplaces / Settings, history jump
     button, a small tip card, and the profile/plan pill.
  2. **Center canvas** on a soft peach → lavender → slate backdrop: hero, URL
     composer with the optional "Your take" box (character counter, turns amber
     near the limit), tone chips, and the **Get Review** CTA. Below it appear the
     scraped product preview (image gallery, price, stars, description, "What
     buyers mention" quote cards, warnings) and the streaming review card with a
     blinking caret, Copy / Regenerate / Save / Stop actions and model metadata.
     Loading shows a skeleton card with an elapsed-seconds timer.
  3. **Right history panel**: "New review" button, debounced search, Favorites
     filter chip with counts, skeleton loading, paginated list of review cards
     with thumbnail, snippet, marketplace, relative time and favorite toggle.
- **Tablet / small laptop (≤1119px)** — the rail collapses to a 76px icon rail;
  the history panel becomes a slide-in drawer opened from a sticky "History"
  button; "New review" and selecting an item work from the drawer.
- **Phone / Cordova (≤839px)** — the rail is hidden, a compact top bar shows the
  brand and History button (with count badge), the composer stacks vertically,
  and a bottom tab bar switches Home / Saved / Stores / Settings. The history
  drawer and inspector modal adapt to small screens.

Design tokens: background `#F7F7F8`, surfaces `#FFFFFF`, borders `#E5E7EB`,
muted text `#6B7280`, ink `#111315`, fills `#F1F2F4`; Plus Jakarta Sans for
display/headings and Inter for body (loaded from Google Fonts with system
fallbacks). Rounded cards (20–26px), pill chips, subtle shadows, and
`prefers-reduced-motion` support.

Views: **Saved** (favorited reviews with one-click copy/unfavorite), **Shops /
Marketplaces** (from `/api/marketplaces` + how to add URLs), **Settings**
(read-only server/config status from `/api/health` + how-it-works steps), and an
**Inspector modal** for any history item (full review, your note, product, and
buyer-review context, favorite toggle and delete with confirmation).

History actions update optimistically: toggling a favorite or deleting from the
inspector refreshes the panel and Saved view. Whenever a new review completes,
search/favorite filters are reset so the new entry is visible at the top.

---

## Cordova (Android + iOS)

`packages/cordova` is a standalone Cordova project (not an npm workspace) whose
`www/index.html` shell loads the hosted SPA from your server:

```bash
cd packages/cordova
npm install
npm run configure -- https://your-review-server.example   # writes config.xml + www/config.js
npx cordova platform add android                          # or ios (macOS + Xcode)
npx cordova run android
```

For local development use `http://10.0.2.2:8787` (Android emulator),
`http://localhost:8787` (iOS simulator) or your LAN IP for a physical phone;
`configure` enables Android cleartext traffic / iOS ATS exceptions only for
`http://` URLs. The wrapper contains **no API keys or secrets**. See
`packages/cordova/README.md` for details and troubleshooting.

---

## Known limitations and notes

- **Meesho has no pre-built Bright Data dataset.** Meesho and other stores go
  through the Fetch API dataset + generic extractor, so pages that are entirely
  client-rendered or bot-protected may yield only partial data (name, price,
  description, images) — or fail with `unparseable_page`. The Fetch API itself
  can take ~1 minute per URL.
- **The Amazon reviews dataset is slow (~3–4 minutes) and frequently blocked**
  ("Sign in to see customer reviews"). That is why Amazon relies first on the
  buyer quotes embedded in the product payload; the separate reviews call only
  happens when fewer than four quotes are present and is non-fatal on failure.
- **Flipkart reviews need a SKU**; when the product record and URL give none, the
  scrape returns the listing's embedded reviews with a warning.
- **No authentication / multi-user isolation.** History is shared across
  everyone who can reach the server. Put it behind auth or a private network
  before exposing it publicly.
- **Scraping is a synchronous request.** The browser holds the `POST /api/scrape`
  connection while Bright Data works; there is no background queue UI yet, though
  `scrape_jobs` is recorded for auditing.
- **Cordova builds need native toolchains** (Android Studio/SDK/JDK, Xcode +
  CocoaPods) which are not bundled here; only the wrapper, configuration script
  and docs are provided.
- **Price/rating display** uses whatever the listing exposes; currencies other
  than INR may appear as returned by the marketplace (e.g. USD on amazon.com).
- **Tone and safety are prompt-enforced** with output normalization as a second
  pass; always skim a generated review before posting it.

## Security checklist

- Keys (`GEMINI_API_KEY`, `BRIGHT_DATA_API_KEY`) are read only in
  `packages/server/src/config.ts`; the Gemini key is sent as a request header.
- The built client bundle contains no secrets (verify `packages/web/dist` if you
  change the web config); only `VITE_API_BASE` (a public URL) is build-time.
- `.env`, embedded PostgreSQL data (`.pgdata`), logs and Cordova platform build
  output are git-ignored.
- Request bodies are size-limited (256 KB) and validated with `zod`.
