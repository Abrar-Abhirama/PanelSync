// Long-running scraper. Run exactly one: `npm run worker` (PM2/systemd keeps it alive).
import pg from 'pg';
import prisma from '../prismaClient.js';
import { crawl, syncPending, isBlocked } from './sync.js';
import { adapters } from './registry.js';

const MIN = 60 * 1000;
const INCREMENTAL_EVERY = 30 * MIN; // first pages of "latest updates"
const FULL_EVERY = 24 * 60 * MIN;   // whole catalogue, picks up comics that dropped off the first pages
const TICK = 1 * MIN;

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

async function tick() {
    // Run history is for the admin page and debugging; a month is plenty.
    await prisma.scrapeRun.deleteMany({ where: { startedAt: { lt: new Date(Date.now() - KEEP_RUNS) } } });
    const sources = await prisma.source.findMany({ where: { enabled: true, key: { in: Object.keys(adapters) } } });
    for (const source of sources) {
        if (stopping) return;
        if (isBlocked(source)) continue;
        try {
            if (await due(source.id, 'full', FULL_EVERY)) {
                console.log(`[worker] ${source.key}: full crawl`);
                console.log(`[worker] ${source.key}:`, await crawl(source, { kind: 'full' }));
            } else if (source.syncRequestedAt || await due(source.id, 'incremental', INCREMENTAL_EVERY)) {
                console.log(`[worker] ${source.key}: incremental crawl`);
                console.log(`[worker] ${source.key}:`, await crawl(source, { kind: 'incremental', maxPages: 10, stopWhenUnchanged: true }));
            }
            if (source.syncRequestedAt) await prisma.source.update({ where: { id: source.id }, data: { syncRequestedAt: null } });
            const fresh = await prisma.source.findUnique({ where: { id: source.id } });
            if (!isBlocked(fresh)) {
                const r = await syncPending(fresh, 30);
                if (r.pending) console.log(`[worker] ${source.key}: details ${r.done}/${r.pending}`);
            }
        } catch (e) {
            console.error(`[worker] ${source.key}: ${e.type || 'ERROR'} ${e.message}`);
        }
    }
}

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
    while (!stopping) {
        try {
            await tick();
        } catch (e) {
            console.error('[worker] tick failed:', e);
        }
        for (let waited = 0; waited < TICK && !stopping; waited += 1000) await new Promise(r => setTimeout(r, 1000));
    }
    await prisma.$disconnect();
    await lock.end();
}

main();
