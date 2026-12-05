import express from 'express';
import prisma from '../prismaClient.js';
import { HttpError, intParam, clampInt, rateLimit } from '../lib/http.js';
import { normalizeTitle } from '../scraper/match.js';
import { syncComicIfStale } from '../scraper/sync.js';

const router = express.Router();

const SORTS = {
    latest: [{ lastChapterAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
    new: [{ createdAt: 'desc' }],
    rating: [{ rating: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
    title: [{ title: 'asc' }],
    popular: [{ bookmarks: { _count: 'desc' } }, { id: 'desc' }],
};
const list = v => (typeof v === 'string' ? v.split(',').map(s => s.trim()).filter(Boolean) : []);

export const comicCard = {
    id: true, title: true, coverUrl: true, rating: true, status: true, type: true,
    latestChapter: true, lastChapterAt: true, genres: true,
    sources: { select: { source: { select: { key: true, name: true, language: true } } } },
};
// Genres (after normalizeGenre) that mark a comic 18+; the frontend blurs its cover unless the reader opts in.
const ADULT = new Set(['Adult', 'Mature', 'Smut', 'Ecchi', 'Ecchi Comedy', 'Hentai', 'Pornographic', 'Sexual Violence']);
export const isAdult = genres => genres.some(g => ADULT.has(g));
export const flattenSources = ({ genres, ...c }) => ({ ...c, adult: isAdult(genres), sources: c.sources.map(s => s.source) });

// Library: filter + sort across all sources.
router.get('/', async (req, res) => {
    const page = clampInt(req.query.page, 1, 1, 10_000);
    const limit = clampInt(req.query.limit, 24, 1, 50);
    const sort = SORTS[req.query.sort] || SORTS.latest;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';

    const where = { latestChapter: { not: null } }; // hide entries the worker has not filled yet
    let ranked = null;
    if (q) {
        ranked = await searchIds(q);
        where.id = { in: ranked };
    }
    const genres = list(req.query.genre);
    if (genres.length) where.genres = { hasEvery: genres };
    // Source and language filter the same entry: "lang=id&source=a,b" = an Indonesian entry from a or b.
    const sources = list(req.query.source);
    const langs = list(req.query.lang);
    if (sources.length || langs.length) {
        where.sources = { some: { source: { ...(sources.length && { key: { in: sources } }), ...(langs.length && { language: { in: langs } }) } } };
    }
    if (typeof req.query.status === 'string' && req.query.status) where.status = { equals: req.query.status, mode: 'insensitive' };
    if (typeof req.query.type === 'string' && req.query.type) where.type = { equals: req.query.type, mode: 'insensitive' };

    let rows, total;
    if (ranked && !req.query.sort) {
        // Search without an explicit sort: best match first (the candidate list is capped, so sort in memory).
        const all = await prisma.comic.findMany({ where, select: comicCard });
        const rank = new Map(ranked.map((id, i) => [id, i]));
        all.sort((a, b) => rank.get(a.id) - rank.get(b.id));
        total = all.length;
        rows = all.slice((page - 1) * limit, page * limit);
    } else {
        [rows, total] = await Promise.all([
            prisma.comic.findMany({ where, orderBy: sort, skip: (page - 1) * limit, take: limit, select: comicCard }),
            prisma.comic.count({ where }),
        ]);
    }
    res.json({ data: rows.map(flattenSources), meta: { total, page, limit, totalPages: Math.ceil(total / limit) } });
});

/** Ids of comics matching q, best first: substring, alt titles, then typo-tolerant trigram similarity.
 *  shortcut: word_similarity() as a function scans the table (fine for tens of thousands of comics);
 *  switch to the indexed `<%` operator with pg_trgm.word_similarity_threshold if search gets slow. */
export async function searchIds(q) {
    const like = `%${q.toLowerCase().replace(/[\\%_]/g, c => `\\${c}`)}%`;
    const key = normalizeTitle(q);
    const rows = await prisma.$queryRaw`
        SELECT id FROM "Comic"
        WHERE lower(title) LIKE ${like}
           OR lower(array_to_string("altTitles", ' ')) LIKE ${like}
           OR ${key} = ANY("matchKeys")
           OR word_similarity(${q.toLowerCase()}, lower(title)) > 0.45
        ORDER BY (lower(title) LIKE ${like}) DESC, word_similarity(${q.toLowerCase()}, lower(title)) DESC, id DESC
        LIMIT 200`;
    return rows.map(r => r.id);
}

// Most read in the last 7 days (falls back to most bookmarked when nobody read anything yet).
router.get('/trending', async (req, res) => {
    const limit = clampInt(req.query.limit, 12, 1, 30);
    const rows = await prisma.$queryRaw`
        SELECT "comicId" AS id, count(DISTINCT "userId") AS readers FROM "ReadingHistory"
        WHERE "readAt" > now() - interval '7 days'
        GROUP BY "comicId" ORDER BY readers DESC LIMIT ${limit}`;
    const ids = rows.map(r => r.id);
    const read = await prisma.comic.findMany({ where: { id: { in: ids } }, select: comicCard });
    read.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    // Top up with the most bookmarked comics while there is little reading data.
    const fill = read.length < limit
        ? await prisma.comic.findMany({ where: { latestChapter: { not: null }, id: { notIn: ids } }, orderBy: SORTS.popular, take: limit - read.length, select: comicCard })
        : [];
    res.json([...read, ...fill].map(flattenSources));
});

router.get('/genres', async (_req, res) => {
    const rows = await prisma.$queryRaw`SELECT DISTINCT unnest(genres) AS genre FROM "Comic" ORDER BY genre`;
    res.json(rows.map(r => r.genre).filter(Boolean));
});

router.get('/:id', async (req, res) => {
    const id = intParam(req.params.id);
    const comic = await prisma.comic.findUnique({
        where: { id },
        include: {
            sources: {
                where: { source: { enabled: true } },
                include: { source: true, _count: { select: { chapters: true } } },
            },
        },
    });
    if (!comic) throw new HttpError(404, 'Comic not found');
    const { matchKeys, sources, ...rest } = comic;
    res.json({
        ...rest,
        adult: isAdult(rest.genres),
        sources: sources
            .sort((a, b) => b.source.priority - a.source.priority || (b.latestChapter ?? 0) - (a.latestChapter ?? 0))
            .map(sc => ({
                key: sc.source.key,
                name: sc.source.name,
                language: sc.source.language,
                health: sc.source.health,
                url: sc.url,
                latestChapter: sc.latestChapter,
                chapterCount: sc._count.chapters,
                lastSyncedAt: sc.lastSyncedAt,
            })),
    });
});

router.get('/:id/chapters', async (req, res) => {
    const id = intParam(req.params.id);
    const sc = await prisma.sourceComic.findFirst({
        where: { comicId: id, source: { key: String(req.query.source || ''), enabled: true } },
        select: { id: true },
    });
    if (!sc) throw new HttpError(404, 'This comic is not available on that source');
    const chapters = await prisma.chapter.findMany({
        where: { sourceComicId: sc.id },
        orderBy: { number: 'desc' },
        select: { id: true, number: true, title: true, releasedAt: true, createdAt: true },
    });
    res.json(chapters);
});

// Ghost sync: refresh sources older than 30 min. Cheap when fresh, so the detail page can call it every visit.
router.post('/:id/sync', rateLimit({ windowMs: 60_000, max: 20 }), async (req, res) => {
    const id = intParam(req.params.id);
    if (!(await prisma.comic.findUnique({ where: { id }, select: { id: true } }))) throw new HttpError(404, 'Comic not found');
    res.json(await syncComicIfStale(id));
});

export default router;
