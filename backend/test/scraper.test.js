import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as cheerio from 'cheerio';
import { get } from '../scraper/http.js';
import { normalizeTitle, matchKeys, parseDate, normalizeGenre, mergeGenres } from '../scraper/match.js';
import { validateListing, validateComic, validatePages } from '../scraper/validate.js';
import { adapterForImage } from '../scraper/registry.js';
import vortex from '../scraper/sources/vortex.js';
import mangadex from '../scraper/sources/mangadex.js';
import komikindo, { chapterNumber } from '../scraper/sources/komikindo.js';
import flame from '../scraper/sources/flame.js';
import kiryuu from '../scraper/sources/kiryuu.js';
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

test('flame reads the catalogue, marks series with a new chapter, and builds CDN page urls', async () => {
    fakeNetwork([
        ['flamecomics.xyz/browse', ok(fixture('flame', 'browse.html'))],
        ['flamecomics.xyz/series/165/c4d31542ab40ff65', ok(fixture('flame', 'chapter.html'))],
        ['flamecomics.xyz/series/165', ok(fixture('flame', 'series.html'))],
        ['flamecomics.xyz/', ok(fixture('flame', 'home.html'))],
    ]);
    const list = validateListing(await flame.browse(1));
    assert.deepEqual(list.map(c => c.sourceComicId), ['165', '99', '158']); // the novel in the fixture is skipped
    assert.ok(list[0].coverUrl.startsWith('https://cdn.flamecomics.xyz/uploads/images/series/165/'));
    assert.ok(list.every(c => c.marker)); // a chapter token from "Latest", else e<last_edit>
    assert.deepEqual(await flame.browse(2), []);

    const comic = validateComic(await flame.getComic('165'));
    assert.equal(comic.title, '30 Years Have Passed Since the Prologue');
    assert.deepEqual(comic.altTitles, ['30 Years Since the Prologue']);
    assert.equal(comic.type, 'Manhwa');
    assert.equal(comic.chapters[0].number, 23);
    assert.equal(comic.chapters[0].sourceChapterId, 'c4d31542ab40ff65');
    assert.ok(!comic.description.includes('<p'));

    const pages = validatePages(await flame.getPages({ sourceComicId: '165', sourceChapterId: 'c4d31542ab40ff65' }));
    assert.equal(pages.length, 3);
    assert.match(pages[0], /^https:\/\/cdn\.flamecomics\.xyz\/uploads\/images\/series\/165\/c4d31542ab40ff65\/30YRS-23-00\.jpg\?\d+$/);
    assert.equal(adapterForImage(pages[0]), flame);
});

test('kiryuu finds the current domain via the portal, chapters from the series page, pages from the API', async () => {
    const calls = fakeNetwork([
        ['https://kiryuu.io', ok(fixture('kiryuu', 'portal.html'))],
        ['/wp/v2/manga?per_page=50&page=1&', ok(fixture('kiryuu', 'list.json'))],
        ['/wp/v2/manga?per_page=50&page=2&', { status: 400, body: '{"code":"rest_post_invalid_page_number"}' }],
        ['/wp/v2/manga?slug=', ok(fixture('kiryuu', 'manga.json'))],
        ['/wp/v2/chapter/847369', ok(fixture('kiryuu', 'chapter.json'))],
        ['v7.kiryuu.to/manga/tonari-no-seki', ok(fixture('kiryuu', 'manga.html'))],
    ]);
    const list = validateListing(await kiryuu.browse(1));
    assert.ok(calls.some(u => u.startsWith('https://v7.kiryuu.to/wp-json/wp/v2/manga?')));
    assert.ok(list[0].marker);
    assert.deepEqual(await kiryuu.browse(2), []);

    const comic = validateComic(await kiryuu.getComic('tonari-no-seki-no-yatsu-ga-souiu-me-de-mitekuru'));
    assert.equal(comic.type, 'Manga');
    assert.equal(comic.status, 'Ongoing');
    assert.deepEqual(comic.genres, ['Ecchi', 'Romance', 'School Life']);
    assert.equal(comic.altTitles.length, 3);
    assert.equal(comic.rating, 7);
    assert.deepEqual(comic.chapters.map(c => [c.number, c.sourceChapterId]).slice(0, 1), [[120, '847369']]);
    assert.ok(comic.chapters[0].releasedAt instanceof Date);

    const pages = validatePages(await kiryuu.getPages({ sourceChapterId: '847369' }));
    assert.equal(pages.length, 3);
    assert.ok(pages.every(u => u.startsWith('https://cdn.kiryuu.io/')));
    assert.equal(adapterForImage(pages[0]), kiryuu);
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
    validateComic({ title: 'T', chapters: [] }); // announced series without chapters yet is valid
    assert.throws(() => validateComic({ title: 'T', chapters: [{ sourceChapterId: '1', number: NaN }] }), { type: 'PARSE' });
    assert.throws(() => validatePages(['http://insecure/x.png']), { type: 'PARSE' });
});

test('titles from different sites normalize to the same key', () => {
    assert.equal(normalizeTitle('Solo Max-Level Newbie!'), 'solo max level newbie');
    assert.deepEqual(matchKeys('The Club', ['The  club ', 'X']), ['the club']);
});

test('genres from different sites end up with one spelling', () => {
    assert.equal(normalizeGenre('School_life'), 'School Life');
    assert.equal(normalizeGenre('Sci-fi'), 'Sci-Fi');
    assert.equal(normalizeGenre('High IQ'), 'High IQ');
    assert.deepEqual(mergeGenres(['Slice of Life', 'academy'], ['Slice Of Life', 'Academy', 'Sci-fi']), ['Slice Of Life', 'Academy', 'Sci-Fi']);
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
