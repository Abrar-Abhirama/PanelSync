# Comicly (PanelSync)

Reads comics from several scanlation sites in one place. One comic can come from several sources,
in several languages (each source has one language: Vortex English, KomikIndo Indonesian); the library
filters by language and source, the reader picks the source, progress follows the chapter number across sources.

```
Browser ──► Next.js (frontend/, :3000) ──/api/* rewrite──► Express API (backend/, :5000) ──► Postgres
                                                                ▲
                                     scraper worker (backend/scraper/worker.js) ─┘  one process, always on
```

| Part | What it does |
|---|---|
| `backend/scraper/sources/<key>.js` | One file per site: `browse(page)`, `getComic(id)`, `getPages(chapter)`. Selectors at the top. |
| `backend/scraper/registry.js` | List of adapters. Image proxy allowlist comes from each adapter's `imageHosts`. |
| `backend/scraper/sync.js` | Listing → DB, details → DB, pages on demand, source health/cooldown. |
| `backend/scraper/worker.js` | One loop per source, side by side (requests stay spaced per site). Every 30 min: first pages of "latest", then details of changed comics, without pausing while a backlog remains. Full crawl daily. |
| `backend/scraper/validate.js` | Decides when a site changed its layout (`PARSE` error) vs. blocked us (`BLOCKED`). |

## Run locally

```bash
docker compose up -d                       # Postgres on :5433
cd backend
cp .env.example .env                       # then fill JWT_SECRET (16+ chars)
npm install && npm run migrate
node createAdmin.js admin 'a-long-password'
npm start                                  # API (macOS: port 5000 is AirPlay, use PORT=5001)
npm run worker                             # scraper, in a second terminal

cd ../frontend
echo 'API_URL=http://localhost:5001' > .env.local   # where the API listens
npm install && npm run dev
```

## Tests

```bash
cd backend
npm test                                   # fixtures only, no network
TEST_DATABASE_URL=postgresql://postgres:<pw>@localhost:5433/comic_test npm test   # + DB tests (throwaway DB, migrated)
npm run check:sources                      # live: 1 listing, 1 comic, 1 chapter per source
```

## Deploy (VPS)

1. `cd backend && npm ci && npm run migrate` (migrations are safe on the old database: they move data, not drop it).
2. Run three processes with PM2/systemd: `npm start` (API), `npm run worker` (exactly one), and the frontend (`npm run build && npm start` with `API_URL=http://127.0.0.1:5000` and `SITE_URL=https://your-domain`).
3. Env: `DATABASE_URL`, `JWT_SECRET` (the API refuses to start without it), `PORT`.

## Add a source

1. `backend/scraper/sources/<key>.js` with the same shape as `vortex.js` (JSON API) or `asura.js` (HTML).
2. Add it to `registry.js`.
3. Save real responses under `scraper/sources/__fixtures__/<key>/` and add a test in `backend/test/scraper.test.js`.
4. Insert the row in a migration: `INSERT INTO "Source" (key, name, language, priority) VALUES ('<key>', '<Name>', 'en', 5);`
   (`language` is the ISO 639-1 code; add its display name to `LANGUAGES` in `frontend/src/app/lib/api.ts`).
5. `npm run check:sources -- <key>`.
