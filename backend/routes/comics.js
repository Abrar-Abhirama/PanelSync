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
    latestChapter: true, lastChapterAt: true,
    sources: { select: { source: { select: { key: true, name: true } } } },
};
export const flattenSources = c => ({ ...c, sources: c.sources.map(s => s.source) });

// Library: filter + sort across all sources.
router.get('/', async (req, res) => {
    const page = clampInt(req.query.page, 1, 1, 10_000);
    const limit = clampInt(req.query.limit, 24, 1, 50);
    const sort = SORTS[req.query.sort] || SORTS.latest;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';

    const where = { latestChapter: { not: null } }; // hide entries the worker has not filled yet
    if (q) where.OR = [{ title: { contains: q, mode: 'insensitive' } }, { matchKeys: { has: normalizeTitle(q) } }];
    const genres = list(req.query.genre);
    if (genres.length) where.genres = { hasEvery: genres };
    const sources = list(req.query.source);
    if (sources.length) where.sources = { some: { source: { key: { in: sources } } } };
    if (typeof req.query.status === 'string' && req.query.status) where.status = { equals: req.query.status, mode: 'insensitive' };
    if (typeof req.query.type === 'string' && req.query.type) where.type = { equals: req.query.type, mode: 'insensitive' };

    const [rows, total] = await Promise.all([
        prisma.comic.findMany({ where, orderBy: sort, skip: (page - 1) * limit, take: limit, select: comicCard }),
        prisma.comic.count({ where }),
    ]);
    res.json({ data: rows.map(flattenSources), meta: { total, page, limit, totalPages: Math.ceil(total / limit) } });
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
        sources: sources
            .sort((a, b) => b.source.priority - a.source.priority || (b.latestChapter ?? 0) - (a.latestChapter ?? 0))
            .map(sc => ({
                key: sc.source.key,
                name: sc.source.name,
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
