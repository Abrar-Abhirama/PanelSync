import * as cheerio from 'cheerio';
import { get, ScrapeError } from '../http.js';
import { parseDate } from '../match.js';

const BASE = 'https://asurascans.com';
const MIN_DELAY = 2500; // Asura challenges bursts; stay slow

// Everything that depends on Asura's markup lives here, so a layout change is a one-place fix.
const SELECTORS = {
    urlToken: 'meta[name="asura-url-token"]',
    grid: '#series-grid',
    gridContainer: '#series-grid-container',
    card: '.series-card',
    cardLink: 'a[href*="/comics/"]',
    cardTitle: 'h3',
    cardChapters: '.p-3 span.rounded', // "62 Chapters"
    chapterLink: 'a[href*="/chapter/"]',
    chapterTitle: '.font-medium',
    chapterDate: '.text-sm, .text-white\\/40, .text-gray-400, .text-gray-500',
    genre: 'a[href*="genre"]',
    pageImage: 'img',
};

// Comic URLs look like /comics/<slug>-<8 hex token>; the token is site-wide and rotates.
const SLUG_RE = /\/comics\/([^/?#]+?)-([0-9a-f]{8})(?:[/?#]|$)/;
let urlToken = null;

const abs = u => (u?.startsWith('http') ? u : u ? `${BASE}${u}` : null);
const text = $el => $el.text().replace(/\s+/g, ' ').trim();

async function fetchPage(url) {
    const html = await get(url, { minDelayMs: MIN_DELAY });
    const $ = cheerio.load(html);
    urlToken = $(SELECTORS.urlToken).attr('content') || urlToken;
    return $;
}

async function comicUrl(slug) {
    if (!urlToken) await fetchPage(`${BASE}/browse?page=1`);
    if (!urlToken) throw new ScrapeError('PARSE', 'asura url token not found');
    return `${BASE}/comics/${slug}-${urlToken}`;
}

/** Fetch a comic or chapter page; on 404 the token probably rotated, refresh it once. */
async function fetchComicPage(slug, path = '') {
    try {
        return await fetchPage(`${await comicUrl(slug)}${path}`);
    } catch (e) {
        if (e.status !== 404) throw e;
        urlToken = null;
        return fetchPage(`${await comicUrl(slug)}${path}`);
    }
}

export function parseBrowse($) {
    const grid = $(SELECTORS.grid);
    if (!grid.length) {
        // Past the last page Asura shows an empty-state message instead of the grid.
        if (/No results found/i.test($(SELECTORS.gridContainer).text())) return [];
        throw new ScrapeError('PARSE', 'asura browse: #series-grid missing');
    }
    return grid.find(SELECTORS.card).toArray().map(el => {
        const $el = $(el);
        const href = $el.find(SELECTORS.cardLink).first().attr('href') || '';
        const m = href.match(SLUG_RE);
        return {
            sourceComicId: m?.[1] || '',
            title: text($el.find(SELECTORS.cardTitle).first()),
            coverUrl: abs($el.find('img').first().attr('src')),
            url: abs(href),
            marker: text($el.find(SELECTORS.cardChapters).first()).match(/\d+/)?.[0] || null, // chapter count
        };
    });
}

export function parseComic($, slug) {
    const og = $('meta[property="og:title"]').attr('content') || $('title').text();
    const title = og.replace(/\s*[|–-]\s*Asura Scans.*$/i, '').trim() || text($('h1').first());
    const body = text($('body'));

    // The synopsis is the longest plain-text block on the page.
    let description = '';
    $('span, p, div').each((_, el) => {
        const clone = $(el).clone();
        clone.children().remove();
        const t = clone.text().trim();
        if (t.length > 80 && t.length > description.length && !t.includes('Early chapters')) description = t;
    });

    const field = re => body.match(re)?.[1]?.trim() || null;
    const status = field(/\b(Ongoing|Completed|Hiatus|Dropped)\b/i);

    const chapters = new Map();
    $(SELECTORS.chapterLink).each((_, el) => {
        const $el = $(el);
        const href = $el.attr('href') || '';
        if (!href.includes(`/comics/${slug}-`)) return; // links to other series
        const id = href.split('/chapter/')[1]?.split(/[/?#]/)[0];
        if (!id || chapters.has(id)) return;
        const label = text($el.find(SELECTORS.chapterTitle).first());
        const number = parseFloat(id.replace('-', '.'));
        chapters.set(id, {
            sourceChapterId: id,
            number: Number.isFinite(number) ? number : parseFloat(label.match(/\d+(?:\.\d+)?/)?.[0]),
            title: label || `Chapter ${id}`,
            url: abs(href),
            releasedAt: parseDate(text($el.find(SELECTORS.chapterDate).last())),
        });
    });

    const rating = parseFloat($('.num').first().text() || field(/Rating\s+([\d.]+)/i));
    return {
        title,
        url: null, // filled by getComic (needs the live token)
        coverUrl: $('meta[property="og:image"]').attr('content') || null,
        description: description || null,
        author: field(/Author\s+([^\n]+?)(?=\s+(?:Artist|Released|Status|Type|Serialization|$))/i),
        artist: field(/Artist\s+([^\n]+?)(?=\s+(?:Author|Released|Status|Type|Serialization|$))/i),
        rating: Number.isFinite(rating) ? rating : null,
        status: status && status[0].toUpperCase() + status.slice(1).toLowerCase(),
        type: 'Manhwa',
        language: 'English',
        altTitles: [],
        genres: [...new Set($(SELECTORS.genre).toArray().map(el => text($(el))).filter(g => g && g.length < 30))],
        chapters: [...chapters.values()],
    };
}

export function parsePages($) {
    const urls = $(SELECTORS.pageImage).toArray()
        .map(el => $(el).attr('src') || $(el).attr('data-src'))
        .filter(u => u && u.includes('/chapters/'));
    return [...new Set(urls)];
}

export default {
    key: 'asura',
    name: 'Asura Scans',
    baseUrl: BASE,
    imageHosts: ['cdn.asurascans.com', 'asurascans.com'],
    referer: `${BASE}/`,
    pagesExpire: false,

    /** Default browse order is "last updated", newest first. */
    async browse(page = 1) {
        return parseBrowse(await fetchPage(`${BASE}/browse?page=${page}`));
    },

    async getComic(slug) {
        const $ = await fetchComicPage(slug);
        return { ...parseComic($, slug), url: await comicUrl(slug) };
    },

    async getPages(chapter) {
        return parsePages(await fetchComicPage(chapter.sourceComicId, `/chapter/${chapter.sourceChapterId}`));
    },
};
