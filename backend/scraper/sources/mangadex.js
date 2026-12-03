import { getJson } from '../http.js';

const API = 'https://api.mangadex.org';
const MIN_DELAY = 250; // MangaDex allows ~5 req/s
const HEADERS = { 'User-Agent': 'Comicly/1.0' }; // MangaDex asks for an honest UA
const opts = { minDelayMs: MIN_DELAY, headers: HEADERS };
const en = obj => obj?.en || Object.values(obj || {})[0] || null;
const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : null);
const TYPE = { ja: 'Manga', ko: 'Manhwa', zh: 'Manhua', 'zh-hk': 'Manhua' };

export default {
    key: 'mangadex',
    name: 'MangaDex',
    baseUrl: 'https://mangadex.org',
    imageHosts: ['uploads.mangadex.org', 'mangadex.network'],
    referer: 'https://mangadex.org/',
    pagesExpire: true, // at-home image URLs are temporary

    async browse(page = 1) {
        const offset = (page - 1) * 50;
        if (offset >= 10000) return []; // API hard limit
        const data = await getJson(`${API}/manga?limit=50&offset=${offset}&includes[]=cover_art&hasAvailableChapters=true&availableTranslatedLanguage[]=en&order[latestUploadedChapter]=desc`, opts);
        return data.data.map(m => {
            const file = m.relationships.find(r => r.type === 'cover_art')?.attributes?.fileName;
            return {
                sourceComicId: m.id,
                title: en(m.attributes.title) || 'Untitled',
                coverUrl: file ? `https://uploads.mangadex.org/covers/${m.id}/${file}.512.jpg` : null,
                url: `https://mangadex.org/title/${m.id}`,
                marker: m.attributes.latestUploadedChapter || null,
            };
        });
    },

    async getComic(id) {
        const { data: m } = await getJson(`${API}/manga/${encodeURIComponent(id)}?includes[]=author&includes[]=artist&includes[]=cover_art`, opts);
        const a = m.attributes;
        const rel = type => m.relationships.find(r => r.type === type)?.attributes;
        const stats = await getJson(`${API}/statistics/manga/${encodeURIComponent(id)}`, opts).catch(() => null);

        const seen = new Set();
        const chapters = [];
        for (let offset = 0; offset < 10000; offset += 500) {
            const feed = await getJson(`${API}/manga/${encodeURIComponent(id)}/feed?limit=500&offset=${offset}&translatedLanguage[]=en&order[chapter]=desc&includeExternalUrl=0`, opts);
            for (const ch of feed.data) {
                const number = parseFloat(ch.attributes.chapter);
                // Several groups translate the same chapter; keep one per number.
                if (!Number.isFinite(number) || seen.has(number) || !ch.attributes.pages) continue;
                seen.add(number);
                chapters.push({
                    sourceChapterId: ch.id,
                    number,
                    title: ch.attributes.title ? `Chapter ${ch.attributes.chapter}: ${ch.attributes.title}` : `Chapter ${ch.attributes.chapter}`,
                    url: `https://mangadex.org/chapter/${ch.id}`,
                    releasedAt: ch.attributes.publishAt ? new Date(ch.attributes.publishAt) : null,
                });
            }
            if (offset + 500 >= feed.total) break;
        }

        const file = rel('cover_art')?.fileName;
        const avg = stats?.statistics?.[id]?.rating?.average;
        return {
            title: en(a.title) || 'Untitled',
            url: `https://mangadex.org/title/${m.id}`,
            coverUrl: file ? `https://uploads.mangadex.org/covers/${m.id}/${file}.512.jpg` : null,
            description: en(a.description),
            author: rel('author')?.name || null,
            artist: rel('artist')?.name || null,
            rating: avg ? Math.round(avg * 100) / 100 : null,
            status: cap(a.status),
            type: TYPE[a.originalLanguage] || null,
            altTitles: (a.altTitles || []).map(t => Object.values(t)[0]).filter(Boolean),
            genres: a.tags.filter(t => t.attributes.group === 'genre').map(t => t.attributes.name.en),
            demographic: cap(a.publicationDemographic),
            releaseDate: a.year ? String(a.year) : null,
            language: 'English',
            chapters,
        };
    },

    async getPages(chapter) {
        const d = await getJson(`${API}/at-home/server/${encodeURIComponent(chapter.sourceChapterId)}`, opts);
        return d.chapter.data.map(f => `${d.baseUrl}/data/${d.chapter.hash}/${f}`);
    },
};
