import express from 'express';
import prisma from '../prismaClient.js';

const router = express.Router();

router.get('/', async (_req, res) => {
    const sources = await prisma.source.findMany({
        where: { enabled: true },
        orderBy: { priority: 'desc' },
        select: { key: true, name: true, language: true, health: true, lastOkAt: true, _count: { select: { sourceComics: true } } },
    });
    res.json(sources.map(({ _count, ...s }) => ({ ...s, comics: _count.sourceComics })));
});

export default router;
