import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as cheerio from 'cheerio';
import { get } from '../scraper/http.js';
import { normalizeTitle, matchKeys, parseDate } from '../scraper/match.js';
import { validateListing, validateComic, validatePages } from '../scraper/validate.js';
import { adapterForImage } from '../scraper/registry.js';
import vortex from '../scraper/sources/vortex.js';
import mangadex from '../scraper/sources/mangadex.js';
import komikindo, { chapterNumber } from '../scraper/sources/komikindo.js';
import { parseBrowse } from '../scraper/sources/asura.js';
import { fixture, fakeNetwork } from './helpers.js';

const ok = body => ({ status: 200, body });

test('a Cloudflare challenge is BLOCKED, never content (also with HTTP 200)', async () => {
    const challenge = fixture('asura', 'challenge.html');
    fakeNetwork([['/a', { status: 403, body: challenge }], ['/b', ok(challenge)]]);
    await assert.rejects(get('https://x.test/a', { minDelayMs: 0 }), { type: 'BLOCKED' });
    await assert.rejects(get('https://x.test/b', { minDelayMs: 0 }), { type: 'BLOCKED' });
});

test('5xx is retried, 404 is not', async () => {
    let n = 0;
    const calls = fakeNetwork([['/flaky', () => (++n < 2 ? { status: 502, body: '' } : ok('fine'))]]);
    assert.equal(await get('https://x.test/flaky', { minDelayMs: 0 }), 'fine');
    await assert.rejects(get('https://x.test/missing', { minDelayMs: 0 }), { type: 'HTTP', status: 404 });
    assert.equal(calls.filter(u => u.endsWith('/missing')).length, 1);
});

test('asura browse parses cards and strips the rotating url token', () => {
    const items = validateListing(parseBrowse(cheerio.load(fixture('asura', 'browse.html'))));
    assert.equal(items.length, 2);
    assert.deepEqual(items[0], {
        sourceComicId: 'unrivaled-spear-demon',
        title: 'Unrivaled Spear Demon',
        coverUrl: 'https://cdn.asurascans.com/asura-images/covers/unrivaled-spear-demon.12b005-400.webp',
        url: 'https://asurascans.com/comics/unrivaled-spear-demon-ce13e3a9',
        marker: '62',
    });
});

test('asura: the "No results found" page past the end is a valid end of list, missing grid is a layout change', () => {
    assert.deepEqual(parseBrowse(cheerio.load(fixture('asura', 'browse-empty.html'))), []);
    assert.throws(() => parseBrowse(cheerio.load('<html><body>redesigned</body></html>')), { type: 'PARSE' });
});

test('vortex adapter maps the API and skips paid chapters', async () => {
    fakeNetwork([
        ['/api/posts?', ok(fixture('vortex', 'posts.json'))],
        ['/api/post?', ok(fixture('vortex', 'post.json'))],
        ['/api/chapters?', ok(fixture('vortex', 'chapters.json'))],
        ['/api/chapter?', ok(fixture('vortex', 'chapter.json'))],
    ]);
    const list = validateListing(await vortex.browse(1));
    assert.equal(list[0].sourceComicId, '278');
    assert.equal(list[0].marker, '2026-12-03T14:58:56.809Z');

    const comic = validateComic(await vortex.getComic('278'));
    assert.equal(comic.title, 'Return of the Sword God-Rank Civil Servant');
    assert.equal(comic.status, 'Hiatus');
    assert.deepEqual(comic.genres, ['Action', 'Fantasy', 'Adventure']);
    assert.equal(comic.chapters[0].number, 98);
    assert.ok(comic.chapters[0].releasedAt instanceof Date);

    const pages = validatePages(await vortex.getPages({ sourceComicId: '278', sourceChapterId: '50556' }));
    assert.equal(pages.length, 3);
    assert.ok(pages[0].startsWith('https://storage.vortexscans.org/'));
});

test('komikindo maps the WordPress API, skips ads, and lets the proxy fetch only mirrors it has seen', async () => {
    const calls = fakeNetwork([
        ['/wp/v2/manga?per_page=50&page=1&', ok(fixture('komikindo', 'list.json'))],
        ['/wp/v2/manga?per_page=50&page=2&', { status: 400, body: '{"code":"rest_post_invalid_page_number"}' }],
        ['/wp/v2/manga?slug=', ok(fixture('komikindo', 'manga.json'))],
        ['/wp/v2/categories?slug=', ok(fixture('komikindo', 'categories.json'))],
        ['/wp/v2/posts?categories=19032', ok(fixture('komikindo', 'chapters.json'))],
        ['-chapter-108/', ok(fixture('komikindo', 'chapter.html'))],
    ]);
    const list = validateListing(await komikindo.browse(1));
    assert.equal(list[0].sourceComicId, '803540-the-heavenly-demon-wants-a-quiet-life');
    assert.ok(list[0].coverUrl.startsWith('https://komikindo.ch/wp-content/'));
    assert.deepEqual(await komikindo.browse(2), []); // past the last page

    const comic = validateComic(await komikindo.getComic('803540-the-heavenly-demon-wants-a-quiet-life'));
    assert.equal(comic.title, 'The Heavenly Demon Wants A Quiet Life');
    assert.equal(comic.type, undefined);
    assert.ok(comic.genres.includes('Action') && comic.genres.includes('Martial Arts'));
    assert.equal(comic.chapters.length, 8);
    assert.match(comic.chapters[0].title, /^Chapter \d+/);
    assert.ok(calls.some(u => u.includes('categories=19032&per_page=100&page=1')));

    const mirror = 'https://bukansiapasiapa.lol/media/1/chapter-1/a.webp';
    assert.equal(adapterForImage(mirror), null, 'unknown mirror before reading a chapter');
    const pages = validatePages(await komikindo.getPages({ url: 'https://komikindo.ch/the-heavenly-demon-wants-a-quiet-life-chapter-108/' }));
    assert.equal(pages.length, 4); // the ad GIF in the same container is skipped
    assert.ok(pages.every(u => u.includes('/media/1948245/chapter-108/')));
    assert.equal(adapterForImage(mirror), komikindo);

    assert.equal(chapterNumber('x-chapter-10-5', ''), 10.5);
    assert.equal(chapterNumber('x-chapter-7-end', ''), 7);
    assert.equal(chapterNumber('x-special', 'X Chapter 3.5'), 3.5);
});

test('mangadex adapter maps the API, one chapter per number, temporary page urls', async () => {
    const id = 'dc07afaa-643a-4bf4-a9d0-b21ecc101736';
    fakeNetwork([
        ['/manga?limit', ok(fixture('mangadex', 'list.json'))],
        [`/statistics/manga/${id}`, ok(fixture('mangadex', 'stats.json'))],
        [`/manga/${id}/feed`, ok(fixture('mangadex', 'feed.json'))],
        [`/manga/${id}?`, ok(fixture('mangadex', 'manga.json'))],
        ['/at-home/server/', ok(fixture('mangadex', 'athome.json'))],
    ]);
    const list = validateListing(await mangadex.browse(1));
    assert.equal(list[0].sourceComicId, id);
    assert.ok(list[0].coverUrl.startsWith(`https://uploads.mangadex.org/covers/${id}/`));

    const comic = validateComic(await mangadex.getComic(id));
    assert.equal(comic.title, 'I Met the Male Lead in Prison');
    assert.deepEqual(comic.chapters.map(c => c.number), [14, 13, 12, 11]);
    assert.ok(comic.author);

    const pages = validatePages(await mangadex.getPages({ sourceChapterId: comic.chapters[0].sourceChapterId }));
    assert.equal(pages.length, 3);
    assert.ok(adapterForImage(pages[0]), 'at-home image host must pass the proxy allowlist');
    assert.equal(mangadex.pagesExpire, true);
});

test('validation turns broken scraper output into PARSE errors', () => {
    assert.throws(() => validateListing([]), { type: 'PARSE' });
    assert.throws(() => validateListing([{ sourceComicId: 'x', title: '' }]), { type: 'PARSE' });
    assert.throws(() => validateComic({ title: 'T', chapters: [] }), { type: 'PARSE' });
    assert.throws(() => validateComic({ title: 'T', chapters: [{ sourceChapterId: '1', number: NaN }] }), { type: 'PARSE' });
    assert.throws(() => validatePages(['http://insecure/x.png']), { type: 'PARSE' });
});

test('titles from different sites normalize to the same key', () => {
    assert.equal(normalizeTitle('Solo Max-Level Newbie!'), 'solo max level newbie');
    assert.deepEqual(matchKeys('The Club', ['The  club ', 'X']), ['the club']);
});

test('relative and absolute release dates parse', () => {
    const now = new Date('2026-12-03T12:00:00Z');
    assert.equal(parseDate('16 hours ago', now).toISOString(), '2026-12-02T20:00:00.000Z');
    assert.equal(parseDate('an hour ago', now).toISOString(), '2026-12-03T11:00:00.000Z');
    assert.equal(parseDate('First Chapter', now), null);
    assert.equal(parseDate('2026-12-01T00:00:00Z', now).toISOString(), '2026-12-01T00:00:00.000Z');
});

test('image proxy allows only https on adapter hosts', () => {
    assert.ok(adapterForImage('https://cdn.asurascans.com/a.webp'));
    assert.ok(adapterForImage('https://abc.def.mangadex.network/data/x.png'));
    for (const bad of [
        'http://cdn.asurascans.com/a.webp',
        'https://localhost/a.png',
        'https://169.254.169.254/latest/meta-data',
        'https://mangadex.network.evil.com/a.png',
        'https://evilasurascans.com/a.png',
        'not a url',
    ]) assert.equal(adapterForImage(bad), null, bad);
});
