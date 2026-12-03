import express from 'express';
import bcrypt from 'bcryptjs';
import prisma from '../prismaClient.js';
import { requireAdmin } from '../lib/auth.js';
import { HttpError, intParam, clampInt } from '../lib/http.js';
import { checkUsername, checkPassword } from './auth.js';

const router = express.Router();
router.use(requireAdmin);

router.get('/stats', async (_req, res) => {
    const [users, comics, chapters, pages, openReports] = await Promise.all([
        prisma.user.count(), prisma.comic.count(), prisma.chapter.count(), prisma.page.count(),
        prisma.report.count({ where: { resolvedAt: null } }),
    ]);
    res.json({ users, comics, chapters, pages, openReports });
});

// ---- Sources & scraper ----

router.get('/sources', async (_req, res) => {
    const sources = await prisma.source.findMany({
        orderBy: { priority: 'desc' },
        include: {
            runs: { orderBy: { startedAt: 'desc' }, take: 8 },
            _count: { select: { sourceComics: true } },
        },
    });
    const pending = await prisma.sourceComic.groupBy({ by: ['sourceId'], where: { needsSync: true }, _count: true });
    const pendingBy = Object.fromEntries(pending.map(p => [p.sourceId, p._count]));
    res.json(sources.map(({ _count, ...s }) => ({ ...s, comics: _count.sourceComics, pending: pendingBy[s.id] || 0 })));
});

router.patch('/sources/:key', async (req, res) => {
    const data = {};
    if (typeof req.body?.enabled === 'boolean') data.enabled = req.body.enabled;
    if (Number.isInteger(req.body?.priority)) data.priority = req.body.priority;
    if (req.body?.unblock === true) Object.assign(data, { blockedUntil: null, health: 'UNKNOWN' });
    const source = await prisma.source.update({ where: { key: req.params.key }, data }).catch(() => null);
    if (!source) throw new HttpError(404, 'Source not found');
    res.json(source);
});

// The worker picks this up within a minute.
router.post('/sources/:key/sync', async (req, res) => {
    const source = await prisma.source.update({ where: { key: req.params.key }, data: { syncRequestedAt: new Date() } }).catch(() => null);
    if (!source) throw new HttpError(404, 'Source not found');
    res.json({ message: `Sync of ${source.name} queued; the worker starts it within a minute.` });
});

// ---- Comic merge / split (fix wrong cross-source matching) ----

router.get('/comics', async (req, res) => {
    const q = String(req.query.q || '').trim();
    const rows = await prisma.comic.findMany({
        where: q ? { title: { contains: q, mode: 'insensitive' } } : {},
        orderBy: { id: 'desc' },
        take: clampInt(req.query.limit, 20, 1, 50),
        select: { id: true, title: true, coverUrl: true, sources: { select: { id: true, title: true, source: { select: { key: true, name: true } } } } },
    });
    res.json(rows);
});

router.post('/comics/:id/merge', async (req, res) => {
    const from = intParam(req.params.id);
    const into = intParam(req.body?.intoId, 'intoId');
    if (from === into) throw new HttpError(400, 'Cannot merge a comic into itself');
    const [a, b] = await Promise.all([from, into].map(id => prisma.comic.findUnique({ where: { id }, include: { sources: true } })));
    if (!a || !b) throw new HttpError(404, 'Comic not found');
    const clash = a.sources.find(s => b.sources.some(t => t.sourceId === s.sourceId));
    if (clash) throw new HttpError(409, 'Both comics already have an entry from the same source; split one first');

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
                genres: [...new Set([...b.genres, ...a.genres])],
                latestChapter: Math.max(a.latestChapter ?? 0, b.latestChapter ?? 0) || null,
                lastChapterAt: [a.lastChapterAt, b.lastChapterAt].filter(Boolean).sort((x, y) => y - x)[0] || null,
                description: b.description || a.description,
                coverUrl: b.coverUrl || a.coverUrl,
            },
        }),
        prisma.comic.delete({ where: { id: from } }),
    ]);
    res.json({ ok: true, comicId: into });
});

router.post('/source-comics/:id/split', async (req, res) => {
    const id = intParam(req.params.id);
    const sc = await prisma.sourceComic.findUnique({ where: { id }, include: { comic: { include: { sources: true } } } });
    if (!sc) throw new HttpError(404, 'Source entry not found');
    if (sc.comic.sources.length < 2) throw new HttpError(400, 'Nothing to split: this is the only source');
    const comic = await prisma.$transaction(async tx => {
        const c = await tx.comic.create({ data: { title: sc.title, coverUrl: sc.comic.coverUrl, matchKeys: [] } });
        await tx.sourceComic.update({ where: { id }, data: { comicId: c.id, needsSync: true } });
        return c;
    });
    res.json({ ok: true, comicId: comic.id });
});

// ---- Reports ----

router.get('/reports', async (_req, res) => {
    res.json(await prisma.report.findMany({
        where: { resolvedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: {
            user: { select: { username: true } },
            chapter: { select: { id: true, number: true, url: true, sourceComic: { select: { comicId: true, title: true, source: { select: { name: true } } } } } },
        },
    }));
});

router.post('/reports/:id/resolve', async (req, res) => {
    await prisma.report.update({ where: { id: intParam(req.params.id) }, data: { resolvedAt: new Date() } });
    res.json({ ok: true });
});

// ---- Users ----

const ROLES = ['USER', 'ADMIN'];
const userSelect = { id: true, username: true, role: true, createdAt: true };

router.get('/users', async (_req, res) => {
    res.json(await prisma.user.findMany({ select: userSelect, orderBy: { id: 'asc' } }));
});

router.post('/users', async (req, res) => {
    const { username, password, role = 'USER' } = req.body || {};
    checkUsername(username);
    checkPassword(password);
    if (!ROLES.includes(role)) throw new HttpError(400, 'Invalid role');
    try {
        res.json(await prisma.user.create({ data: { username, password: await bcrypt.hash(password, 10), role }, select: userSelect }));
    } catch (e) {
        if (e.code === 'P2002') throw new HttpError(400, 'Username already taken');
        throw e;
    }
});

router.put('/users/:id', async (req, res) => {
    const id = intParam(req.params.id);
    const { username, password, role } = req.body || {};
    const data = {};
    if (username) { checkUsername(username); data.username = username; }
    if (password) { checkPassword(password); data.password = await bcrypt.hash(password, 10); }
    if (role) {
        if (!ROLES.includes(role)) throw new HttpError(400, 'Invalid role');
        if (id === req.userId && role !== 'ADMIN') throw new HttpError(400, 'You cannot remove your own admin role');
        data.role = role;
    }
    try {
        res.json(await prisma.user.update({ where: { id }, data, select: userSelect }));
    } catch (e) {
        if (e.code === 'P2002') throw new HttpError(400, 'Username already taken');
        if (e.code === 'P2025') throw new HttpError(404, 'User not found');
        throw e;
    }
});

router.delete('/users/:id', async (req, res) => {
    const id = intParam(req.params.id);
    if (id === req.userId) throw new HttpError(400, 'You cannot delete yourself');
    const { count } = await prisma.user.deleteMany({ where: { id } });
    if (!count) throw new HttpError(404, 'User not found');
    res.json({ ok: true });
});

export default router;
