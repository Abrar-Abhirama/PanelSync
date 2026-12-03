import express from 'express';
import prisma from '../prismaClient.js';
import { requireAuth } from '../lib/auth.js';
import { HttpError, intParam } from '../lib/http.js';
import { comicCard, flattenSources } from './comics.js';

const router = express.Router();
router.use(requireAuth);

router.post('/toggle', async (req, res) => {
    const comicId = intParam(req.body?.comicId, 'comicId');
    const key = { userId: req.userId, comicId };
    const { count } = await prisma.bookmark.deleteMany({ where: key });
    if (count) return res.json({ bookmarked: false });
    try {
        await prisma.bookmark.create({ data: key });
    } catch (e) {
        if (e.code === 'P2003') throw new HttpError(404, 'Comic not found');
        if (e.code !== 'P2002') throw e; // double click: already bookmarked
    }
    res.json({ bookmarked: true });
});

// Bookmarks with the user's progress, so the UI can show "new chapters".
router.get('/', async (req, res) => {
    const rows = await prisma.bookmark.findMany({
        where: { userId: req.userId },
        orderBy: { createdAt: 'desc' },
        select: { comic: { select: { ...comicCard, readingProgress: { where: { userId: req.userId }, select: { chapterNumber: true, chapterId: true } } } } },
    });
    res.json(rows.map(({ comic: { readingProgress, ...c } }) => {
        const p = readingProgress[0];
        return {
            ...flattenSources(c),
            progress: p || null,
            hasNew: !!p && c.latestChapter != null && c.latestChapter > p.chapterNumber,
        };
    }));
});

// For the header badge: bookmarked comics with chapters past the user's progress.
router.get('/new-count', async (req, res) => {
    const [{ count }] = await prisma.$queryRaw`
        SELECT count(*)::int AS count FROM "Bookmark" b
        JOIN "Comic" c ON c.id = b."comicId"
        JOIN "ReadingProgress" p ON p."userId" = b."userId" AND p."comicId" = b."comicId"
        WHERE b."userId" = ${req.userId} AND c."latestChapter" > p."chapterNumber"`;
    res.json({ count });
});

router.get('/ids', async (req, res) => {
    const rows = await prisma.bookmark.findMany({ where: { userId: req.userId }, select: { comicId: true } });
    res.json(rows.map(r => r.comicId));
});

export default router;
