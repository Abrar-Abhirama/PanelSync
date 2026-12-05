// KomikIndo (Indonesian). Series and chapter lists come from the site's public WordPress REST API;
// page images only from the public chapter page, because the API's image CDN is closed to the public.
import * as cheerio from 'cheerio';
import { get, getJson } from '../http.js';

// The site changes domain now and then (.id, .co, .ch...). curl follows the old domain's redirect; if the old
// domain dies without one, the worker alerts after 6 h of silence and KOMIKINDO_URL points it at the new one.
const SITE = (process.env.KOMIKINDO_URL || 'https://komikindo.ch').replace(/\/$/, '');
const API = `${SITE}/wp-json/wp/v2`;
const MIN_DELAY = 1500;
const PER_PAGE = 50;

const SELECTORS = {
    pageImage: '#chimg-auh img', // inside #Baca_Komik, which also holds ad banners
};

// The chapter page serves images from mirror domains that rotate (*.lol, *.asia). The image proxy may only
// fetch hosts this adapter has just read from a chapter page. Lives in the API process, like the page cache.
const mirrorHosts = new Set();

const text = html => cheerio.load(html || '', null, false).text().replace(/\s+/g, ' ').trim();
const cover = item => item.yoast_head_json?.og_image?.[0]?.url || null;
const words = s => s.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
const classValues = (item, prefix) => (item.class_list || []).filter(c => c.startsWith(prefix)).map(c => words(c.slice(prefix.length)));

/** "solo-leveling-chapter-10-5" -> 10.5, else the number in the title. */
export function chapterNumber(slug, title) {
    const m = slug.match(/chapter-(\d+)(?:-(\d+))?(?:-[a-z]+)*$/);
    if (m) return parseFloat(m[2] ? `${m[1]}.${m[2]}` : m[1]);
    const t = title.match(/chapter\s*(\d+(?:\.\d+)?)/i);
    return t ? parseFloat(t[1]) : NaN;
}

export function parsePages($) {
    const urls = $(SELECTORS.pageImage).toArray()
        .map(el => $(el).attr('src') || $(el).attr('data-src'))
        .filter(u => u && /^https:\/\/[^/]+\/media\/\d+\//.test(u));
    return [...new Set(urls)];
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
    key: 'komikindo',
    name: 'KomikIndo',
    language: 'id',
    baseUrl: SITE,
    imageHosts: [new URL(SITE).hostname],
    // Covers stored under an earlier domain, plus the rotating chapter mirrors.
    allowsImageHost: host => /^(www\.)?komikindo\.[a-z]{2,6}$/.test(host) || mirrorHosts.has(host),
    referer: `${SITE}/`,
    pagesExpire: true, // mirror domains rotate, so stored URLs would go stale

    /** Most recently updated series first. */
    async browse(page = 1) {
        const items = await listJson(`${API}/manga?per_page=${PER_PAGE}&page=${page}&orderby=modified&order=desc&_fields=id,slug,link,modified_gmt,title,yoast_head_json.og_image`);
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
        const [manga] = await getJson(`${API}/manga?slug=${s}&_fields=id,slug,link,title,content,class_list,yoast_head_json.og_image`, { minDelayMs: MIN_DELAY });
        const [category] = await getJson(`${API}/categories?slug=${s}&_fields=id`, { minDelayMs: MIN_DELAY });
        if (!manga || !category) return { title: manga ? text(manga.title?.rendered) : '', chapters: [] };

        const posts = [];
        for (let page = 1; ; page++) {
            const batch = await listJson(`${API}/posts?categories=${category.id}&per_page=100&page=${page}&_fields=id,slug,link,title,date_gmt`);
            posts.push(...batch);
            if (batch.length < 100) break;
        }
        return {
            title: text(manga.title?.rendered),
            url: manga.link,
            coverUrl: cover(manga),
            description: text(manga.content?.rendered) || null,
            // class_list has 'type-manga' for every series (it is the WordPress post type), so no comic type here.
            language: 'Indonesian',
            demographic: classValues(manga, 'demographic-')[0] || null,
            genres: [...classValues(manga, 'genres-'), ...classValues(manga, 'theme-')],
            altTitles: [],
            chapters: posts
                .map(p => ({
                    sourceChapterId: String(p.id),
                    number: chapterNumber(p.slug, text(p.title?.rendered)),
                    title: text(p.title?.rendered).replace(/^.*?(chapter\s*[\d.]+.*)$/i, (_, c) => c.charAt(0).toUpperCase() + c.slice(1)),
                    url: p.link,
                    releasedAt: p.date_gmt ? new Date(`${p.date_gmt}Z`) : null,
                }))
                .filter(c => Number.isFinite(c.number)),
        };
    },

    async getPages(chapter) {
        const urls = parsePages(cheerio.load(await get(chapter.url, { minDelayMs: MIN_DELAY })));
        for (const u of urls) mirrorHosts.add(new URL(u).hostname);
        return urls;
    },
};
