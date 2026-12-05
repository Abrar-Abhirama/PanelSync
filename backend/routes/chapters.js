import express from 'express';
import prisma from '../prismaClient.js';
import { HttpError, intParam, rateLimit } from '../lib/http.js';
import { optionalAuth } from '../lib/auth.js';
import { getChapterPages } from '../scraper/sync.js';

const router = express.Router();
const refreshLimit = rateLimit({ windowMs: 60_000, max: 10 });

// ?refresh=1 re-scrapes the page list, so it is rate limited; plain reads are not.
router.get('/:id', (req, res, next) => (req.query.refresh === '1' ? refreshLimit(req, res, next) : next()), async (req, res) => {
    const id = intParam(req.params.id);
    const ch = await prisma.chapter.findUnique({
        where: { id },
        include: { sourceComic: { include: { source: true, comic: { select: { id: true, title: true, coverUrl: true } } } } },
    });
    if (!ch) throw new HttpError(404, 'Chapter not found');
    const { sourceComic: sc } = ch;

    const near = dir => prisma.chapter.findFirst({
        where: { sourceComicId: sc.id, number: dir === 'prev' ? { lt: ch.number } : { gt: ch.number } },
        orderBy: { number: dir === 'prev' ? 'desc' : 'asc' },
        select: { id: true, number: true },
    });
    const [prev, next, alternatives] = await Promise.all([
        near('prev'),
        near('next'),
        // Same chapter on other sources, offered when this one is broken.
        prisma.chapter.findMany({
            where: { number: ch.number, id: { not: ch.id }, sourceComic: { comicId: sc.comicId, source: { enabled: true } } },
            select: { id: true, sourceComic: { select: { source: { select: { key: true, name: true, language: true } } } } },
        }),
    ]);

    let pages = [], pageError = null;
    if (req.query.pages === '0') return res.json({ id: ch.id, number: ch.number, title: ch.title, comic: sc.comic }); // metadata only, no scraping
    try {
        pages = (await getChapterPages(id, { refresh: req.query.refresh === '1' })) || [];
    } catch (e) {
        pageError = { type: e.type || 'ERROR', message: e.type === 'BLOCKED' ? `${sc.source.name} is temporarily blocking us` : 'Could not load pages from the source' };
        console.warn(`[chapter ${id}] ${e.type || ''} ${e.message}`);
    }

    res.json({
        id: ch.id,
        number: ch.number,
        title: ch.title,
        releasedAt: ch.releasedAt,
        sourceUrl: ch.url,
        comic: sc.comic,
        source: { key: sc.source.key, name: sc.source.name },
        prevChapterId: prev?.id ?? null,
        nextChapterId: next?.id ?? null,
        alternatives: alternatives.map(a => ({ id: a.id, ...a.sourceComic.source })),
        pages,
        pageError,
    });
});

router.post('/:id/report', optionalAuth, rateLimit({ windowMs: 60_000, max: 5 }), async (req, res) => {
    const chapterId = intParam(req.params.id);
    const reason = String(req.body?.reason || '').trim().slice(0, 500);
    if (!reason) throw new HttpError(400, 'Please describe the problem');
    if (!(await prisma.chapter.findUnique({ where: { id: chapterId }, select: { id: true } }))) throw new HttpError(404, 'Chapter not found');
    await prisma.report.create({ data: { chapterId, reason, userId: req.userId } });
    res.json({ ok: true });
});

export default router;
