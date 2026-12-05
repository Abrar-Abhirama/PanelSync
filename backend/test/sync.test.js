// Needs a throwaway database: TEST_DATABASE_URL=postgresql://.../comic_test (migrated). Skipped otherwise.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
const skip = !url && 'TEST_DATABASE_URL not set';
let prisma, sync, adapters;

before(async () => {
    if (skip) return;
    process.env.DATABASE_URL = url;
    prisma = (await import('../prismaClient.js')).default;
    sync = await import('../scraper/sync.js');
    adapters = (await import('../scraper/registry.js')).adapters;
    await prisma.$executeRawUnsafe('TRUNCATE "Comic", "ScrapeRun", "Report", "User" RESTART IDENTITY CASCADE');
    await prisma.source.updateMany({ data: { enabled: true, blockedUntil: null, health: 'UNKNOWN' } });
});
after(async () => prisma?.$disconnect());

const src = key => prisma.source.findUnique({ where: { key } });
const chapter = (id, number) => ({ sourceChapterId: String(id), number, title: `Chapter ${number}`, url: `https://x/${id}`, releasedAt: new Date() });

test('the same comic from two sources becomes one Comic', { skip }, async () => {
    await sync.ingestListing(await src('asura'), [{ sourceComicId: 'solo-max-level-newbie', title: 'Solo Max-Level Newbie', coverUrl: null, marker: '240' }]);
    await sync.ingestListing(await src('vortex'), [
        { sourceComicId: '99', title: 'Solo Max Level Newbie', coverUrl: null, marker: 'a' },
        { sourceComicId: '100', title: 'Something Else', coverUrl: null, marker: 'a' },
    ]);
    const comics = await prisma.comic.findMany({ include: { sources: true }, orderBy: { id: 'asc' } });
    assert.equal(comics.length, 2);
    assert.equal(comics[0].sources.length, 2);
});

test('a second entry from the SAME source is never merged into an existing comic', { skip }, async () => {
    await sync.ingestListing(await src('asura'), [{ sourceComicId: 'solo-max-level-newbie-2', title: 'Solo Max-Level Newbie', coverUrl: null }]);
    assert.equal(await prisma.comic.count(), 3);
});

test('listing marks only changed entries for a detail sync', { skip }, async () => {
    await prisma.sourceComic.updateMany({ data: { needsSync: false } });
    const vortex = await src('vortex');
    const r = await sync.ingestListing(vortex, [
        { sourceComicId: '99', title: 'Solo Max Level Newbie', marker: 'b' },
        { sourceComicId: '100', title: 'Something Else', marker: 'a' },
    ]);
    assert.deepEqual([r.created, r.changed], [0, 1]);
    assert.deepEqual((await prisma.sourceComic.findMany({ where: { needsSync: true } })).map(s => s.sourceComicId), ['99']);
});

test('detail sync stores chapters once and updates latest', { skip }, async () => {
    const original = adapters.vortex.getComic;
    adapters.vortex.getComic = async () => ({ title: 'Solo Max Level Newbie', genres: ['Action'], altTitles: [], chapters: [chapter(1, 1), chapter(2, 2)] });
    try {
        const sc = await prisma.sourceComic.findFirst({ where: { sourceComicId: '99' } });
        assert.equal((await sync.syncSourceComic(sc.id)).newChapters, 2);
        assert.equal((await sync.syncSourceComic(sc.id)).newChapters, 0);
        const comic = await prisma.comic.findUnique({ where: { id: sc.comicId } });
        assert.equal(comic.latestChapter, 2);
        assert.deepEqual(comic.genres, ['Action']);
        assert.ok(comic.lastChapterAt);
    } finally {
        adapters.vortex.getComic = original;
    }
});

test('alt titles from a detail sync link a comic that arrived under another name', { skip }, async () => {
    await sync.ingestListing(await src('asura'), [{ sourceComicId: 'the-reincarnated-streamer', title: 'The Reincarnated Streamer', marker: '1' }]);
    await sync.ingestListing(await src('vortex'), [{ sourceComicId: '500', title: 'Max Level Broadcaster', marker: '1' }]);
    const asuraEntry = await prisma.sourceComic.findFirst({ where: { sourceComicId: 'the-reincarnated-streamer' } });
    const vortexEntry = await prisma.sourceComic.findFirst({ where: { sourceComicId: '500' } });
    assert.notEqual(asuraEntry.comicId, vortexEntry.comicId);

    const original = adapters.vortex.getComic;
    adapters.vortex.getComic = async () => ({ title: 'Max Level Broadcaster', altTitles: ['The Reincarnated Streamer'], chapters: [chapter(50, 1)] });
    try {
        const r = await sync.syncSourceComic(vortexEntry.id);
        assert.equal(r.comicId, Math.min(asuraEntry.comicId, vortexEntry.comicId));
        const merged = await prisma.comic.findUnique({ where: { id: r.comicId }, include: { sources: true } });
        assert.equal(merged.sources.length, 2);

        // An admin split must stick: the next sync does not link it back.
        const split = await prisma.comic.create({ data: { title: 'x', matchKeys: [], noAutoMerge: true } });
        await prisma.sourceComic.update({ where: { id: vortexEntry.id }, data: { comicId: split.id } });
        assert.equal((await sync.syncSourceComic(vortexEntry.id)).comicId, split.id);
    } finally {
        adapters.vortex.getComic = original;
    }
});

test('parallel readers of a fresh chapter scrape it once and store pages once', { skip }, async () => {
    const original = adapters.vortex.getPages;
    let calls = 0;
    adapters.vortex.getPages = async () => { calls++; await new Promise(r => setTimeout(r, 50)); return ['https://storage.vortexscans.org/1.webp', 'https://storage.vortexscans.org/2.webp']; };
    try {
        const ch = await prisma.chapter.findFirst({ where: { number: 1 } });
        const [a, b] = await Promise.all([sync.getChapterPages(ch.id), sync.getChapterPages(ch.id)]);
        assert.deepEqual(a, b);
        assert.equal(calls, 1);
        assert.equal(await prisma.page.count({ where: { chapterId: ch.id } }), 2);
    } finally {
        adapters.vortex.getPages = original;
    }
});

test('refresh replaces stored page URLs that went stale', { skip }, async () => {
    const original = adapters.vortex.getPages;
    adapters.vortex.getPages = async () => ['https://storage.vortexscans.org/new-1.webp'];
    try {
        const ch = await prisma.chapter.findFirst({ where: { number: 1, sourceComic: { source: { key: 'vortex' } } } });
        await prisma.page.deleteMany({ where: { chapterId: ch.id } });
        await prisma.page.create({ data: { chapterId: ch.id, pageNumber: 1, imageUrl: 'https://storage.vortexscans.org/old.webp' } });
        assert.deepEqual(await sync.getChapterPages(ch.id), ['https://storage.vortexscans.org/old.webp']); // stored pages win without refresh
        assert.deepEqual(await sync.getChapterPages(ch.id, { refresh: true }), ['https://storage.vortexscans.org/new-1.webp']);
        assert.deepEqual((await prisma.page.findMany({ where: { chapterId: ch.id } })).map(p => p.imageUrl), ['https://storage.vortexscans.org/new-1.webp']);
    } finally {
        adapters.vortex.getPages = original;
    }
});

test('a block puts the source on cooldown and stops further fetches', { skip }, async () => {
    const original = adapters.vortex.getComic;
    let calls = 0;
    adapters.vortex.getComic = async () => { calls++; const e = new Error('Blocked (403)'); e.type = 'BLOCKED'; throw e; };
    try {
        await prisma.sourceComic.updateMany({ where: { source: { key: 'vortex' } }, data: { needsSync: true } });
        const r = await sync.syncPending(await src('vortex'));
        assert.equal(r.done, 0);
        assert.equal(calls, 1);
        const v = await src('vortex');
        assert.equal(v.health, 'BLOCKED');
        assert.ok(sync.isBlocked(v));
        await assert.rejects(sync.getChapterPages((await prisma.chapter.findFirst({ where: { number: 2 } })).id), { type: 'BLOCKED' });
    } finally {
        adapters.vortex.getComic = original;
        await prisma.source.update({ where: { key: 'vortex' }, data: { blockedUntil: null, health: 'UNKNOWN' } });
    }
});

test('search tolerates typos and treats % and _ literally', { skip }, async () => {
    process.env.JWT_SECRET ||= 'test-secret-0123456789';
    const { searchIds } = await import('../routes/comics.js');
    const solo = await prisma.comic.findFirst({ where: { title: 'Solo Max-Level Newbie' } });
    assert.equal((await searchIds('solo max levle'))[0], solo.id);
    assert.deepEqual(await searchIds('%'), []);
    assert.deepEqual(await searchIds('_'), []);
});
