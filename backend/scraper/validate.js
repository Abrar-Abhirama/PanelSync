import { ScrapeError } from './http.js';

// One place that decides "the source changed its structure" (PARSE) vs data that is fine.
// The AI auto-fix pipeline will key off PARSE errors thrown here.
const fail = (what, detail) => { throw new ScrapeError('PARSE', `${what}: ${detail}`); };
const isUrl = u => typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u);

export function validateListing(items, { allowEmpty = false } = {}) {
    if (!Array.isArray(items)) fail('listing', 'not an array');
    if (!items.length && !allowEmpty) fail('listing', 'no items found');
    items.forEach((c, i) => {
        if (!c.sourceComicId) fail('listing', `item ${i} has no sourceComicId`);
        if (!c.title?.trim()) fail('listing', `item ${i} (${c.sourceComicId}) has no title`);
        if (c.coverUrl && !isUrl(c.coverUrl)) fail('listing', `item ${i} bad coverUrl ${c.coverUrl}`);
    });
    return items;
}

export function validateComic(comic) {
    if (!comic?.title?.trim()) fail('comic', 'no title');
    if (!Array.isArray(comic.chapters)) fail('comic', 'chapters is not an array');
    // An empty list is valid: a series can be announced before its first chapter.
    const ids = new Set();
    for (const ch of comic.chapters) {
        if (!ch.sourceChapterId) fail('comic', `chapter without id in ${comic.title}`);
        if (!Number.isFinite(ch.number)) fail('comic', `chapter ${ch.sourceChapterId} has no number`);
        if (ids.has(ch.sourceChapterId)) fail('comic', `duplicate chapter id ${ch.sourceChapterId}`);
        ids.add(ch.sourceChapterId);
    }
    return comic;
}

export function validatePages(pages) {
    if (!Array.isArray(pages) || !pages.length) fail('pages', 'no images found');
    const bad = pages.find(u => !isUrl(u));
    if (bad) fail('pages', `bad image url ${bad}`);
    return pages;
}
