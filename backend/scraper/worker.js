// Long-running scraper. Run exactly one: `npm run worker` (PM2/systemd keeps it alive).
import pg from 'pg';
import prisma from '../prismaClient.js';
import { crawl, syncPending, isBlocked } from './sync.js';
import { adapters } from './registry.js';
import { notify } from './notify.js';

const MIN = 60 * 1000;
const INCREMENTAL_EVERY = 30 * MIN; // first pages of "latest updates"
const FULL_EVERY = 24 * 60 * MIN;   // whole catalogue, picks up comics that dropped off the first pages
const TICK = 1 * MIN;
const DETAIL_BATCH = 30;

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stopping = true; console.log('[worker] stopping after current step'); });

const RETRY_AFTER_FAIL = 30 * MIN;

/** Due when the last OK run is older than `every`, but a failed run is not retried for 30 min (no hammering a broken site). */
async function due(sourceId, kind, every) {
    const [ok, any] = await Promise.all([
        prisma.scrapeRun.findFirst({ where: { sourceId, kind, status: 'OK' }, orderBy: { startedAt: 'desc' } }),
        prisma.scrapeRun.findFirst({ where: { sourceId, kind }, orderBy: { startedAt: 'desc' } }),
    ]);
    const now = Date.now();
    return now - (ok?.startedAt.getTime() || 0) > every && now - (any?.startedAt.getTime() || 0) > RETRY_AFTER_FAIL;
}

const KEEP_RUNS = 30 * 24 * 60 * MIN;

/** One source: crawl when due, then fetch details of changed comics. Returns true when more are waiting. */
async function work(key) {
    const source = await prisma.source.findUnique({ where: { key } });
    if (!source?.enabled || isBlocked(source)) return false;
    if (await due(source.id, 'full', FULL_EVERY)) {
        console.log(`[worker] ${key}: full crawl`);
        console.log(`[worker] ${key}:`, await crawl(source, { kind: 'full' }));
    } else if (source.syncRequestedAt || await due(source.id, 'incremental', INCREMENTAL_EVERY)) {
        console.log(`[worker] ${key}: incremental crawl`);
        console.log(`[worker] ${key}:`, await crawl(source, { kind: 'incremental', maxPages: 10, stopWhenUnchanged: true }));
    }
    if (source.syncRequestedAt) await prisma.source.update({ where: { id: source.id }, data: { syncRequestedAt: null } });
    const fresh = await prisma.source.findUnique({ where: { id: source.id } });
    if (!isBlocked(fresh)) {
        const r = await syncPending(fresh, DETAIL_BATCH);
        if (r.pending) console.log(`[worker] ${key}: details ${r.done}/${r.pending}`);
        return r.pending === DETAIL_BATCH && r.done > 0; // a full batch that made progress: keep going
    }
    return false;
}

/** Run fn, then wait `pause` unless fn says there is more to do; repeat until stopping. Errors never end the loop. */
async function loop(name, fn, pause) {
    while (!stopping) {
        let more = false;
        try {
            more = await fn();
        } catch (e) {
            console.error(`[worker] ${name}: ${e.type || 'ERROR'} ${e.message}`);
        }
        if (more === true) continue; // backlog: requests are already spaced per site by http.js
        for (let waited = 0; waited < pause && !stopping; waited += 1000) await new Promise(r => setTimeout(r, 1000));
    }
}

// Run history is for the admin page and debugging; a month is plenty.
const prune = async () => { await prisma.scrapeRun.deleteMany({ where: { startedAt: { lt: new Date(Date.now() - KEEP_RUNS) } } }); };

// Network errors and dead domains do not change a source's health, so also alert on long silence. Once per outage.
const SILENT_AFTER = 6 * 60 * MIN;
const silent = new Set();
async function checkSilent() {
    const sources = await prisma.source.findMany({ where: { enabled: true }, select: { key: true, name: true, lastOkAt: true, lastError: true } });
    for (const s of sources) {
        const quiet = !s.lastOkAt || s.lastOkAt < new Date(Date.now() - SILENT_AFTER);
        if (quiet && !silent.has(s.key)) await notify(`${s.name} has not answered for 6+ hours. Last error: ${s.lastError || 'none'}`);
        if (quiet) silent.add(s.key); else silent.delete(s.key);
    }
}
const hourly = async () => { await prune(); await checkSilent(); };

async function main() {
    // One worker at a time, enforced by Postgres (a dedicated connection holds the lock).
    const lock = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await lock.connect();
    const { rows } = await lock.query('SELECT pg_try_advisory_lock(727001) AS ok');
    if (!rows[0].ok) {
        console.error('[worker] another worker is already running; exiting');
        process.exit(1);
    }
    console.log('[worker] started');
    // Sources run side by side: each is a different site, and http.js spaces requests per host,
    // so this is as polite per site as running them one after another, just not waiting on each other.
    await Promise.all([
        ...Object.keys(adapters).map(key => loop(key, () => work(key), TICK)),
        loop('hourly', hourly, 60 * MIN),
    ]);
    await prisma.$disconnect();
    await lock.end();
}

main();
