// Kiryuu (Indonesian). Series metadata and page images from the site's public WordPress REST API,
// the chapter list from the series page (the API has no series -> chapters link).
import * as cheerio from 'cheerio';
import { get, getJson, ScrapeError } from '../http.js';

const PORTAL = 'https://kiryuu.io'; // always links to the current reading domain (v7.kiryuu.to, later v8...)
const FALLBACK_BASE = 'https://v7.kiryuu.to';
const MIN_DELAY = 1500;
const PER_PAGE = 50;

const SELECTORS = {
    portalLink: 'a[href*=".kiryuu.to"]',
    chapter: '#chapter-list [data-chapter-number]',
    chapterTitle: 'span',
};

let base = null;
/** The current domain, read once per process from the portal. */
async function siteBase() {
    if (base) return base;
    try {
        const href = cheerio.load(await get(PORTAL, { minDelayMs: MIN_DELAY }))(SELECTORS.portalLink).first().attr('href');
        base = href ? new URL(href).origin : FALLBACK_BASE;
    } catch {
        base = FALLBACK_BASE;
    }
    return base;
}
const api = async path => `${await siteBase()}/wp-json/wp/v2${path}`;

const text = html => cheerio.load(html || '', null, false).text().replace(/\s+/g, ' ').trim();
// Some uploads are linked as http://; the same host serves https.
const https = u => (u ? u.replace(/^http:\/\//, 'https://') : null);
const cover = m => https(m.yoast_head_json?.og_image?.[0]?.url || m.metadata?.meta?.thumbnail);
const terms = (m, taxonomy) => (m.metadata?.tax || []).filter(t => t.taxonomy === taxonomy).map(t => t.name);

/** Chapter id is the number after the dot: /manga/<slug>/chapter-120.847369/ */
export function parseChapters($) {
    return $(SELECTORS.chapter).toArray().map(el => {
        const $el = $(el);
        const url = $el.find('a').first().attr('href') || '';
        const datetime = $el.find('time').attr('datetime');
        return {
            sourceChapterId: url.match(/\.(\d+)\/?$/)?.[1] || '',
            number: parseFloat($el.attr('data-chapter-number')),
            title: text($el.find(SELECTORS.chapterTitle).first().html()) || null,
            url,
            releasedAt: datetime ? new Date(datetime) : null,
        };
    }).filter(c => c.sourceChapterId && Number.isFinite(c.number));
}

async function listJson(url) {
    try {
        return await getJson(url, { minDelayMs: MIN_DELAY });
    } catch (e) {
        if (e.status === 400) return []; // WordPress answers 400 for a page past the end
        throw e;
    }
}

export default {
    key: 'kiryuu',
    name: 'Kiryuu',
    language: 'id',
    baseUrl: PORTAL,
    imageHosts: ['kiryuu.io', 'kiryuu.to'], // cdn.kiryuu.io for pages, v*.kiryuu.to for covers
    referer: `${FALLBACK_BASE}/`,
    pagesExpire: false,

    /** Most recently updated series first. */
    async browse(page = 1) {
        const items = await listJson(await api(`/manga?per_page=${PER_PAGE}&page=${page}&orderby=modified&order=desc&_fields=id,slug,link,modified_gmt,title,yoast_head_json.og_image`));
        return items.map(m => ({
            sourceComicId: m.slug,
            title: text(m.title?.rendered),
            coverUrl: cover(m),
            url: m.link,
            marker: m.modified_gmt || null,
        }));
    },

    async getComic(slug) {
        const s = encodeURIComponent(slug);
        const [manga] = await getJson(await api(`/manga?slug=${s}&_fields=id,slug,link,title,content,metadata,yoast_head_json.og_image`), { minDelayMs: MIN_DELAY });
        if (!manga) throw new ScrapeError('HTTP', `kiryuu: series ${slug} not found`, 404);
        // shortcut: the series page is CDN-cached, so a brand-new chapter can show up one sync later.
        const $ = cheerio.load(await get(manga.link, { minDelayMs: MIN_DELAY }));
        const meta = manga.metadata?.meta || {};
        const score = parseFloat(meta.score);
        return {
            title: text(manga.title?.rendered),
            url: manga.link,
            coverUrl: cover(manga),
            description: text(manga.content?.rendered) || null,
            author: terms(manga, 'series-author').join(', ') || null,
            artist: terms(manga, 'artist').join(', ') || null,
            rating: score > 0 ? score : null,
            status: terms(manga, 'status')[0] || null,
            type: terms(manga, 'type')[0] || null,
            language: 'Indonesian',
            releaseDate: meta.released || null,
            altTitles: (meta.alternative_title || '').split(',').map(t => t.trim()).filter(Boolean),
            genres: terms(manga, 'genre'),
            chapters: parseChapters($),
        };
    },

    async getPages(chapter) {
        const { content } = await getJson(await api(`/chapter/${encodeURIComponent(chapter.sourceChapterId)}?_fields=content`), { minDelayMs: MIN_DELAY });
        const $ = cheerio.load(content?.rendered || '', null, false);
        return [...new Set($('img').toArray().map(el => https($(el).attr('src'))).filter(Boolean))];
    },
};
