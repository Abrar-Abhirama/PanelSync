// Everything that moves data from a source site into the database. Used by the API and the worker.
import prisma from '../prismaClient.js';
import { adapterFor } from './registry.js';
import { ScrapeError } from './http.js';
import { validateListing, validateComic, validatePages } from './validate.js';
import { matchKeys, mergeGenres } from './match.js';
import { notify } from './notify.js';

const BLOCK_COOLDOWN_MS = 30 * 60 * 1000;
export const STALE_MS = 30 * 60 * 1000;

export const isBlocked = source => !!source.blockedUntil && source.blockedUntil > new Date();

export async function noteSourceOk(source) {
    if (source.health === 'OK' && source.lastOkAt > new Date(Date.now() - 60_000)) return;
    await prisma.source.update({
        where: { id: source.id },
        data: { health: 'OK', lastOkAt: new Date(), lastCheckAt: new Date(), blockedUntil: null },
    });
    if (source.health === 'BROKEN' || source.health === 'BLOCKED') await notify(`${source.name} works again (was ${source.health}).`);
}

export async function noteSourceError(source, err) {
    const data = { lastCheckAt: new Date(), lastError: `${err.type || 'ERROR'}: ${err.message}`.slice(0, 2000) };
    if (err.type === 'BLOCKED') Object.assign(data, { health: 'BLOCKED', blockedUntil: new Date(Date.now() + BLOCK_COOLDOWN_MS) });
    if (err.type === 'PARSE') data.health = 'BROKEN';
    await prisma.source.update({ where: { id: source.id }, data });
    // Only on the change, not on every failed request; the worker reads the source fresh each round.
    if (data.health && data.health !== source.health) await notify(`${source.name} is ${data.health}: ${data.lastError}`);
}

function assertUsable(source) {
    if (!source.enabled) throw new ScrapeError('DISABLED', `${source.name} is disabled`);
    if (isBlocked(source)) throw new ScrapeError('BLOCKED', `${source.name} is cooling down after a block`);
}

/** Find the Comic this listing item belongs to, or create one. Never links two entries of one source. */
async function findOrCreateComic(sourceId, { title, coverUrl }) {
    const keys = matchKeys(title);
    if (keys.length) {
        const match = await prisma.comic.findFirst({
            where: { matchKeys: { hasSome: keys }, sources: { none: { sourceId } } },
            orderBy: { id: 'asc' },
            select: { id: true },
        });
        if (match) return match.id;
    }
    const comic = await prisma.comic.create({ data: { title, coverUrl, matchKeys: keys } });
    return comic.id;
}

/** Move everything of comic `from` into `into` and delete `from`. Returns false if both have an entry from one source. */
export async function mergeComics(from, into) {
    const [a, b] = await Promise.all([from, into].map(id => prisma.comic.findUnique({ where: { id }, include: { sources: true } })));
    if (!a || !b) return null;
    if (a.sources.some(s => b.sources.some(t => t.sourceId === s.sourceId))) return false;
    await prisma.$transaction([
        prisma.sourceComic.updateMany({ where: { comicId: from }, data: { comicId: into } }),
        prisma.$executeRaw`INSERT INTO "Bookmark" ("userId", "comicId", "createdAt") SELECT "userId", ${into}, "createdAt" FROM "Bookmark" WHERE "comicId" = ${from} ON CONFLICT DO NOTHING`,
        prisma.$executeRaw`INSERT INTO "ReadingProgress" ("userId", "comicId", "chapterId", "chapterNumber", "pageNumber", "updatedAt") SELECT "userId", ${into}, "chapterId", "chapterNumber", "pageNumber", "updatedAt" FROM "ReadingProgress" WHERE "comicId" = ${from} ON CONFLICT DO NOTHING`,
        prisma.readingHistory.updateMany({ where: { comicId: from }, data: { comicId: into } }),
        prisma.comic.update({
            where: { id: into },
            data: {
                matchKeys: [...new Set([...b.matchKeys, ...a.matchKeys])],
                altTitles: [...new Set([...b.altTitles, a.title, ...a.altTitles])].filter(t => t !== b.title),
                genres: mergeGenres(b.genres, a.genres),
                latestChapter: Math.max(a.latestChapter ?? 0, b.latestChapter ?? 0) || null,
                lastChapterAt: [a.lastChapterAt, b.lastChapterAt].filter(Boolean).sort((x, y) => y - x)[0] || null,
                description: b.description || a.description,
                coverUrl: b.coverUrl || a.coverUrl,
            },
        }),
        prisma.comic.delete({ where: { id: from } }),
    ]);
    return true;
}

/** After alt titles arrive, link comics that turn out to be the same work. The older comic id is kept. */
async function relinkByKeys(comicId) {
    const c = await prisma.comic.findUnique({ where: { id: comicId }, include: { sources: { select: { sourceId: true } } } });
    if (!c || c.noAutoMerge || !c.matchKeys.length) return comicId;
    const others = await prisma.comic.findMany({
        where: {
            id: { not: comicId }, noAutoMerge: false, matchKeys: { hasSome: c.matchKeys },
            sources: { none: { sourceId: { in: c.sources.map(s => s.sourceId) } } },
        },
        orderBy: { id: 'asc' }, take: 1, select: { id: true },
    });
    if (!others.length) return comicId;
    const [keep, drop] = [comicId, others[0].id].sort((x, y) => x - y);
    return (await mergeComics(drop, keep)) ? keep : comicId;
}

/** Store one listing page. Marks entries whose listing changed so the worker refreshes them. */
export async function ingestListing(source, items) {
    const existing = await prisma.sourceComic.findMany({
        where: { sourceId: source.id, sourceComicId: { in: items.map(i => i.sourceComicId) } },
    });
    const byId = new Map(existing.map(e => [e.sourceComicId, e]));
    let created = 0, changed = 0;

    for (const it of items) {
        const old = byId.get(it.sourceComicId);
        if (old) {
            if (old.listingMarker !== (it.marker ?? null)) {
                await prisma.sourceComic.update({
                    where: { id: old.id },
                    data: { listingMarker: it.marker ?? null, needsSync: true, url: it.url || old.url, title: it.title },
                });
                changed++;
            }
            continue;
        }
        const comicId = await findOrCreateComic(source.id, it);
        try {
            await prisma.sourceComic.create({
                data: { comicId, sourceId: source.id, sourceComicId: it.sourceComicId, title: it.title, url: it.url, listingMarker: it.marker ?? null },
            });
            created++;
        } catch (e) {
            if (e.code !== 'P2002') throw e; // another process inserted it first
        }
    }
    return { seen: items.length, created, changed };
}

/** Fetch details + chapter list of one SourceComic and merge into the DB. */
export async function syncSourceComic(sourceComicId) {
    const sc = await prisma.sourceComic.findUnique({ where: { id: sourceComicId }, include: { source: true, comic: true } });
    assertUsable(sc.source);
    let data;
    try {
        data = validateComic(await adapterFor(sc.source.key).getComic(sc.sourceComicId));
    } catch (e) {
        await noteSourceError(sc.source, e);
        throw e;
    }
    await noteSourceOk(sc.source);

    const known = new Set((await prisma.chapter.findMany({ where: { sourceComicId: sc.id }, select: { sourceChapterId: true } }))
        .map(c => c.sourceChapterId));
    const fresh = data.chapters.filter(c => !known.has(c.sourceChapterId));
    if (fresh.length) {
        await prisma.chapter.createMany({
            data: fresh.map(c => ({ sourceComicId: sc.id, sourceChapterId: c.sourceChapterId, number: c.number, title: c.title, url: c.url, releasedAt: c.releasedAt })),
            skipDuplicates: true,
        });
    }

    const latest = data.chapters.length ? Math.max(...data.chapters.map(c => c.number)) : null;
    const newestDate = fresh.length
        ? new Date(Math.max(...fresh.map(c => (c.releasedAt || new Date()).getTime())))
        : null;
    await prisma.sourceComic.update({
        where: { id: sc.id },
        data: { title: data.title, url: data.url || sc.url, latestChapter: latest, needsSync: false, lastSyncedAt: new Date() },
    });

    // Comic metadata: first source to provide a field wins; lists are merged.
    const c = sc.comic;
    await prisma.comic.update({
        where: { id: c.id },
        data: {
            coverUrl: c.coverUrl || data.coverUrl,
            description: c.description || data.description,
            author: c.author || data.author,
            artist: c.artist || data.artist,
            rating: c.rating ?? data.rating,
            status: data.status || c.status,
            type: c.type || data.type,
            language: c.language || data.language || 'English',
            demographic: c.demographic || data.demographic,
            releaseDate: c.releaseDate || data.releaseDate,
            altTitles: [...new Set([...c.altTitles, ...(data.altTitles || [])])],
            genres: mergeGenres(c.genres, data.genres || []),
            matchKeys: [...new Set([...c.matchKeys, ...matchKeys(data.title, data.altTitles)])],
            latestChapter: latest == null ? c.latestChapter : Math.max(c.latestChapter ?? 0, latest),
            ...(newestDate && (!c.lastChapterAt || newestDate > c.lastChapterAt) ? { lastChapterAt: newestDate } : {}),
        },
    });
    const comicId = await relinkByKeys(c.id);
    return { newChapters: fresh.length, comicId };
}

const inflightComic = new Map();
/** Refresh a comic's sources that are older than STALE_MS. Concurrent calls share one run. */
export function syncComicIfStale(comicId) {
    if (inflightComic.has(comicId)) return inflightComic.get(comicId);
    const run = (async () => {
        const stale = await prisma.sourceComic.findMany({
            where: {
                comicId,
                source: { enabled: true },
                OR: [{ lastSyncedAt: null }, { lastSyncedAt: { lt: new Date(Date.now() - STALE_MS) } }],
            },
            include: { source: true },
        });
        let newChapters = 0, mergedInto = comicId;
        for (const sc of stale) {
            if (isBlocked(sc.source)) continue;
            try {
                const r = await syncSourceComic(sc.id);
                newChapters += r.newChapters;
                mergedInto = r.comicId;
            } catch (e) {
                console.warn(`[sync] comic ${comicId} via ${sc.source.key}: ${e.type || ''} ${e.message}`);
            }
        }
        return { newChapters, comicId: mergedInto };
    })().finally(() => inflightComic.delete(comicId));
    inflightComic.set(comicId, run);
    return run;
}

// shortcut: expiring page URLs (MangaDex) are cached in memory of the API process for 10 min.
const expiringPages = new Map();
const inflightPages = new Map();

/** Image URLs of a chapter; scraped on first request and stored. */
/** `refresh`: ignore stored/cached URLs and scrape again (the reader asks for this when images stop loading). */
export function getChapterPages(chapterId, { refresh = false } = {}) {
    if (inflightPages.has(chapterId)) return inflightPages.get(chapterId);
    const run = (async () => {
        const ch = await prisma.chapter.findUnique({
            where: { id: chapterId },
            include: { pages: { orderBy: { pageNumber: 'asc' } }, sourceComic: { include: { source: true } } },
        });
        if (!ch) return null;
        const { source } = ch.sourceComic;
        const adapter = adapterFor(source.key);
        if (!refresh && !adapter.pagesExpire && ch.pages.length) return ch.pages.map(p => p.imageUrl);

        const cached = expiringPages.get(chapterId);
        if (!refresh && cached && cached.until > Date.now()) return cached.urls;

        assertUsable(source);
        let urls;
        try {
            urls = validatePages(await adapter.getPages({
                sourceComicId: ch.sourceComic.sourceComicId,
                sourceChapterId: ch.sourceChapterId,
                url: ch.url,
            }));
        } catch (e) {
            await noteSourceError(source, e);
            throw e;
        }
        await noteSourceOk(source);

        if (adapter.pagesExpire) {
            expiringPages.set(chapterId, { urls, until: Date.now() + 10 * 60 * 1000 });
        } else {
            await prisma.$transaction([
                prisma.page.deleteMany({ where: { chapterId } }),
                prisma.page.createMany({ data: urls.map((imageUrl, i) => ({ chapterId, pageNumber: i + 1, imageUrl })) }),
            ]);
            await prisma.chapter.update({ where: { id: chapterId }, data: { pagesFetchedAt: new Date() } });
        }
        return urls;
    })().finally(() => inflightPages.delete(chapterId));
    inflightPages.set(chapterId, run);
    return run;
}

/** Walk a source's listing (newest first). Incremental runs stop at the first page with no changes. */
export async function crawl(source, { kind, maxPages = Infinity, stopWhenUnchanged = false }) {
    const run = await prisma.scrapeRun.create({ data: { sourceId: source.id, kind } });
    const totals = { itemsSeen: 0, itemsNew: 0 };
    try {
        assertUsable(source);
        const adapter = adapterFor(source.key);
        for (let page = 1; page <= maxPages; page++) {
            const items = validateListing(await adapter.browse(page), { allowEmpty: page > 1 });
            if (!items.length) break;
            const r = await ingestListing(source, items);
            totals.itemsSeen += r.seen;
            totals.itemsNew += r.created;
            if (stopWhenUnchanged && r.created + r.changed === 0) break;
        }
        await noteSourceOk(source);
        await prisma.scrapeRun.update({ where: { id: run.id }, data: { ...totals, status: 'OK', finishedAt: new Date() } });
    } catch (e) {
        if (e.type !== 'DISABLED') await noteSourceError(source, e);
        await prisma.scrapeRun.update({
            where: { id: run.id },
            data: { ...totals, status: 'FAILED', finishedAt: new Date(), errorType: e.type || 'ERROR', error: String(e.message).slice(0, 2000) },
        });
        throw e;
    }
    return totals;
}

/** Fetch details for entries the listing marked as changed. Stops early on a block or repeated parse errors. */
export async function syncPending(source, limit = 30) {
    const pending = await prisma.sourceComic.findMany({
        where: { sourceId: source.id, needsSync: true },
        orderBy: [{ lastSyncedAt: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }],
        take: limit,
        select: { id: true },
    });
    if (!pending.length) return { pending: 0, done: 0 }; // nothing to do: no run row, the worker ticks every minute
    const run = await prisma.scrapeRun.create({ data: { sourceId: source.id, kind: 'details' } });
    let done = 0, parseErrors = 0, lastError = null;
    for (const { id } of pending) {
        try {
            await syncSourceComic(id);
            done++;
            parseErrors = 0;
        } catch (e) {
            lastError = e;
            if (e.type === 'BLOCKED' || e.type === 'DISABLED') break;
            if (e.type === 'PARSE' && ++parseErrors >= 3) break; // layout changed, stop hammering
            // One bad comic should not stop the batch; skip it until the listing changes again.
            if (e.type === 'PARSE' || e.status === 404) await prisma.sourceComic.update({ where: { id }, data: { needsSync: false } });
        }
    }
    const failed = lastError && done === 0 && pending.length > 0;
    await prisma.scrapeRun.update({
        where: { id: run.id },
        data: {
            status: failed ? 'FAILED' : 'OK', finishedAt: new Date(), itemsSeen: pending.length, itemsNew: done,
            errorType: lastError?.type || null, error: lastError ? String(lastError.message).slice(0, 2000) : null,
        },
    });
    return { pending: pending.length, done };
}
