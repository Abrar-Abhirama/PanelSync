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

async function lastRun(sourceId, kind) {
    const r = await prisma.scrapeRun.findFirst({ where: { sourceId, kind, status: 'OK' }, orderBy: { startedAt: 'desc' } });
    return r?.startedAt?.getTime() || 0;
}

async function tick() {
    const sources = await prisma.source.findMany({ where: { enabled: true, key: { in: Object.keys(adapters) } } });
    for (const source of sources) {
        if (stopping) return;
        if (isBlocked(source)) continue;
        const now = Date.now();
        try {
            if (now - await lastRun(source.id, 'full') > FULL_EVERY) {
                console.log(`[worker] ${source.key}: full crawl`);
                console.log(`[worker] ${source.key}:`, await crawl(source, { kind: 'full' }));
            } else if (source.syncRequestedAt || now - await lastRun(source.id, 'incremental') > INCREMENTAL_EVERY) {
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
