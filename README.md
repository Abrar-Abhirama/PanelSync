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

## Deploy (VPS, Docker)

Everything (Postgres, API, worker, frontend, Caddy for HTTPS) runs from `docker-compose.prod.yml`. Tested on 2 GB RAM;
add 2 GB swap first, because `next build` needs memory: `fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile`
(and add `/swapfile none swap sw 0 0` to `/etc/fstab`).

```bash
# once: install Docker (curl -fsSL https://get.docker.com | sh), then
git clone <repo> comicly && cd comicly && git checkout multi-source-redesign
cp .env.prod.example .env && nano .env          # passwords, DOMAIN, SITE_URL, Telegram
docker compose -f docker-compose.prod.yml up -d --build      # migrations run when the api starts
docker compose -f docker-compose.prod.yml exec api node createAdmin.js <username> <password>

# update to a new version
git pull && docker compose -f docker-compose.prod.yml up -d --build

# logs
docker compose -f docker-compose.prod.yml logs -f worker
```

- Domain: point its DNS A record at the VPS, set `DOMAIN=comicly.example.com` and `SITE_URL=https://comicly.example.com`; Caddy gets the certificate itself. Only ports 80/443 are open; the database is not reachable from outside.
- Moving data from another server or from your laptop: make a backup there (below), copy the `.sql.gz` over, start only the database (`docker compose -f docker-compose.prod.yml up -d db`), restore it, then start the rest.
- Disable sources you do not want (Asura is blocked by Cloudflare) on the Admin page.

## Backups

`scripts/backup.sh` writes a gzip dump to `backups/` and keeps 7 days (`KEEP_DAYS`). On the VPS, run it daily from cron:

```
0 3 * * * COMPOSE_FILE=docker-compose.prod.yml /root/comicly/scripts/backup.sh >> /var/log/comicly-backup.log 2>&1
```

Restore into an empty database: `gunzip -c backups/<file>.sql.gz | docker compose -f docker-compose.prod.yml exec -T db psql -U postgres comic_platform`.
Backups on the same disk do not survive losing the VPS; now and then copy one off it (`scp root@vps:comicly/backups/<file> .`).

## Alerts

The worker and API send a Telegram message when a source turns BROKEN (layout changed) or BLOCKED, when it works again,
and when a source has not answered for 6 hours (site down, domain moved). Setup: talk to @BotFather, `/newbot`, copy the
token into `TELEGRAM_BOT_TOKEN`; send your bot any message, open `https://api.telegram.org/bot<token>/getUpdates` and copy
`chat.id` into `TELEGRAM_CHAT_ID`. Without them, alerts only go to the log.

If KomikIndo moves to a new domain without redirecting, set `KOMIKINDO_URL=https://komikindo.<new>` and restart.

## Add a source

1. `backend/scraper/sources/<key>.js` with the same shape as `vortex.js` (JSON API) or `asura.js` (HTML).
2. Add it to `registry.js`.
3. Save real responses under `scraper/sources/__fixtures__/<key>/` and add a test in `backend/test/scraper.test.js`.
4. Insert the row in a migration: `INSERT INTO "Source" (key, name, language, priority) VALUES ('<key>', '<Name>', 'en', 5);`
   (`language` is the ISO 639-1 code; add its display name to `LANGUAGES` in `frontend/src/app/lib/api.ts`).
5. `npm run check:sources -- <key>`.
