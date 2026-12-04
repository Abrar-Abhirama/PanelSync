// Flame Comics (English). A Next.js site: every page carries its data as JSON in #__NEXT_DATA__,
// so no HTML selectors are involved except that one script tag.
import * as cheerio from 'cheerio';
import { get, ScrapeError } from '../http.js';

const SITE = 'https://flamecomics.xyz';
const CDN = 'https://cdn.flamecomics.xyz/uploads/images/series';
const MIN_DELAY = 2000;

export function pageProps(html) {
    const raw = cheerio.load(html)('#__NEXT_DATA__').text();
    try {
        return JSON.parse(raw).props.pageProps;
    } catch {
        throw new ScrapeError('PARSE', 'flame: #__NEXT_DATA__ missing or not JSON');
    }
}

const fetchProps = path => get(`${SITE}${path}`, { minDelayMs: MIN_DELAY }).then(pageProps);
const text = html => cheerio.load(html || '', null, false).text().replace(/\s+/g, ' ').trim();
const cover = s => (s.cover ? `${CDN}/${s.series_id}/${s.cover}?${s.last_edit}` : null);

export default {
    key: 'flame',
    name: 'Flame Comics',
    language: 'en',
    baseUrl: SITE,
    imageHosts: ['flamecomics.xyz'],
    referer: `${SITE}/`,
    pagesExpire: false,

    /** The whole catalogue is one page (~170 series). */
    async browse(page = 1) {
        if (page > 1) return [];
        const [{ series }, home] = await Promise.all([fetchProps('/browse'), fetchProps('/')]);
        if (!Array.isArray(series)) throw new ScrapeError('PARSE', 'flame browse: no series list');
        // The catalogue has no latest chapter, the home page's "Latest" block does. last_edit only changes on
        // metadata edits, so a series that drops out of "Latest" costs one extra detail sync; harmless.
        const newest = new Map();
        for (const block of home.latestEntries?.blocks || []) {
            for (const s of block.series || []) if (s.chapters?.[0]) newest.set(s.series_id, s.chapters[0].token);
        }
        return series.filter(s => s.series_id != null).map(s => ({ // the catalogue also lists novels (novel_id)
            sourceComicId: String(s.series_id),
            title: s.title?.trim(),
            coverUrl: cover(s),
            url: `${SITE}/series/${s.series_id}`,
            marker: newest.get(s.series_id) || `e${s.last_edit}`,
        }));
    },

    async getComic(id) {
        const { series: s, chapters = [] } = await fetchProps(`/series/${encodeURIComponent(id)}`);
        if (!s) throw new ScrapeError('PARSE', `flame series ${id}: no series data`);
        return {
            title: s.title?.trim(),
            url: `${SITE}/series/${s.series_id}`,
            coverUrl: cover(s),
            description: text(s.description) || null,
            author: s.author?.join(', ') || null,
            artist: s.artist?.join(', ') || null,
            status: s.status || null,
            type: s.type || null,
            releaseDate: s.year ? String(s.year) : null,
            altTitles: s.altTitles || [],
            genres: s.tags || [],
            chapters: chapters.map(c => {
                const number = parseFloat(c.chapter);
                return {
                    sourceChapterId: c.token,
                    number,
                    title: c.title ? `Chapter ${number}: ${c.title}` : `Chapter ${number}`,
                    url: `${SITE}/series/${s.series_id}/${c.token}`,
                    releasedAt: c.release_date ? new Date(c.release_date * 1000) : null,
                };
            }),
        };
    },

    async getPages(chapter) {
        const { chapter: c } = await fetchProps(`/series/${encodeURIComponent(chapter.sourceComicId)}/${encodeURIComponent(chapter.sourceChapterId)}`);
        const images = Object.entries(c?.images || {}).sort(([a], [b]) => a - b).map(([, img]) => img.name);
        return images.map(name => `${CDN}/${c.series_id}/${c.token}/${encodeURIComponent(name)}?${c.edit_time}`);
    },
};
