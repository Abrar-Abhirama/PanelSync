import express from 'express';
import prisma from '../prismaClient.js';
import { requireAuth } from '../lib/auth.js';
import { HttpError, intParam, clampInt } from '../lib/http.js';

const router = express.Router();
router.use(requireAuth);

/** Save where the user is: progress per comic + a "read" mark per chapter. */
async function recordRead(userId, chapterId, pageNumber, readAt = new Date()) {
    const ch = await prisma.chapter.findUnique({
        where: { id: chapterId },
        select: { id: true, number: true, sourceComic: { select: { comicId: true } } },
    });
    if (!ch) return null;
    const comicId = ch.sourceComic.comicId;
    const current = await prisma.readingProgress.findUnique({ where: { userId_comicId: { userId, comicId } } });
    if (!current || current.updatedAt <= readAt) {
        const data = { chapterId, chapterNumber: ch.number, pageNumber, updatedAt: readAt };
        await prisma.readingProgress.upsert({
            where: { userId_comicId: { userId, comicId } },
            update: data,
            create: { userId, comicId, ...data },
        });
    }
    await prisma.readingHistory.upsert({
        where: { userId_chapterId: { userId, chapterId } },
        update: { readAt },
        create: { userId, chapterId, comicId, readAt },
    });
    return { comicId };
}

router.post('/progress', async (req, res) => {
    const chapterId = intParam(req.body?.chapterId, 'chapterId');
    const pageNumber = clampInt(req.body?.pageNumber, 1, 1, 10_000);
    const r = await recordRead(req.userId, chapterId, pageNumber);
    if (!r) throw new HttpError(404, 'Chapter not found');
    res.json({ ok: true });
});

// Merge progress a guest made in localStorage into the account after login.
router.post('/import', async (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 500) : [];
    let imported = 0;
    for (const it of items) {
        const chapterId = Number(it?.chapterId);
        const readAt = new Date(it?.readAt);
        if (!Number.isInteger(chapterId) || chapterId < 1 || isNaN(readAt) || readAt > new Date()) continue;
        if (await recordRead(req.userId, chapterId, clampInt(it.pageNumber, 1, 1, 10_000), readAt)) imported++;
    }
    res.json({ imported });
});

router.get('/recent', async (req, res) => {
    const rows = await prisma.readingProgress.findMany({
        where: { userId: req.userId },
        orderBy: { updatedAt: 'desc' },
        take: clampInt(req.query.limit, 20, 1, 100),
        select: {
            chapterId: true, chapterNumber: true, pageNumber: true, updatedAt: true,
            comic: { select: { id: true, title: true, coverUrl: true, latestChapter: true } },
            chapter: { select: { title: true } },
        },
    });
    res.json(rows.map(({ chapter, ...r }) => ({ ...r, chapterTitle: chapter.title })));
});

// Progress + which chapter numbers were read (numbers, so marks carry across sources).
router.get('/comics/:comicId', async (req, res) => {
    const comicId = intParam(req.params.comicId, 'comicId');
    const [progress, read] = await Promise.all([
        prisma.readingProgress.findUnique({
            where: { userId_comicId: { userId: req.userId, comicId } },
            select: { chapterId: true, chapterNumber: true, pageNumber: true, updatedAt: true },
        }),
        prisma.readingHistory.findMany({ where: { userId: req.userId, comicId }, select: { chapter: { select: { number: true } } } }),
    ]);
    res.json({ progress, readNumbers: [...new Set(read.map(r => r.chapter.number))] });
});

router.get('/settings', async (req, res) => {
    const u = await prisma.user.findUnique({ where: { id: req.userId }, select: { sourceOrder: true } });
    res.json({ sourceOrder: u?.sourceOrder || [] });
});

router.put('/settings', async (req, res) => {
    const wanted = Array.isArray(req.body?.sourceOrder) ? req.body.sourceOrder.filter(k => typeof k === 'string').slice(0, 20) : null;
    if (!wanted) throw new HttpError(400, 'sourceOrder must be a list of source keys');
    const known = new Set((await prisma.source.findMany({ select: { key: true } })).map(s => s.key));
    const sourceOrder = [...new Set(wanted)].filter(k => known.has(k));
    await prisma.user.update({ where: { id: req.userId }, data: { sourceOrder } });
    res.json({ sourceOrder });
});

router.delete('/history', async (req, res) => {
    await prisma.$transaction([
        prisma.readingProgress.deleteMany({ where: { userId: req.userId } }),
        prisma.readingHistory.deleteMany({ where: { userId: req.userId } }),
    ]);
    res.json({ ok: true });
});

export default router;
