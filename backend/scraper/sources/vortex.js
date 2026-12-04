import { getJson } from '../http.js';

// Their storage has file names with raw spaces ("The Executioner.webp").
const safeUrl = u => (u ? u.replace(/ /g, '%20') : null);

const API = 'https://api.vortexscans.org/api';
const SITE = 'https://vortexscans.org';
const MIN_DELAY = 800;

const title = s => s?.replace(/\s+/g, ' ').trim();
const cap = s => (s ? s.charAt(0) + s.slice(1).toLowerCase() : null); // "ONGOING" -> "Ongoing"
// Paid chapters are listed but have no images for us.
const free = ch => !ch.isLocked || ch.isAccessible;

export default {
    key: 'vortex',
    name: 'Vortex Scans',
    baseUrl: SITE,
    imageHosts: ['storage.vortexscans.org', 'vortexscans.org'],
    referer: `${SITE}/`,
    pagesExpire: false,

    /** Newest updates first. */
    async browse(page = 1) {
        const data = await getJson(`${API}/posts?page=${page}&perPage=30`, { minDelayMs: MIN_DELAY });
        return (data.posts || [])
            .filter(p => !p.isNovel && p.postStatus === 'PUBLIC')
            .map(p => ({
                sourceComicId: String(p.id),
                title: title(p.postTitle),
                coverUrl: safeUrl(p.featuredImage),
                url: `${SITE}/series/${p.slug}`,
                marker: p.lastChapterAddedAt || String(p._count?.chapters ?? ''),
            }));
    },

    async getComic(sourceComicId) {
        const id = encodeURIComponent(sourceComicId);
        const { post } = await getJson(`${API}/post?postId=${id}`, { minDelayMs: MIN_DELAY });
        const chapters = [];
        for (let skip = 0; ; skip += 500) {
            const res = await getJson(`${API}/chapters?postId=${id}&skip=${skip}&take=500&order=desc`, { minDelayMs: MIN_DELAY });
            const batch = res.post?.chapters || [];
            chapters.push(...batch);
            if (batch.length < 500) break;
        }
        return {
            title: title(post.postTitle),
            url: `${SITE}/series/${post.slug}`,
            coverUrl: safeUrl(post.featuredImage),
            description: post.postContent?.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim() || null,
            author: post.author || null,
            artist: post.artist || null,
            rating: post.averageRating ?? null,
            status: cap(post.seriesStatus),
            type: cap(post.seriesType),
            altTitles: (post.alternativeTitles || '').split(/[,\n]/).map(s => s.trim()).filter(Boolean),
            genres: (post.genres || []).map(g => g.name),
            releaseDate: post.releaseYear ? String(post.releaseYear) : null,
            chapters: chapters.filter(free).map(ch => ({
                sourceChapterId: String(ch.id),
                number: Number(ch.number),
                title: ch.title ? `Chapter ${ch.number}: ${ch.title}` : `Chapter ${ch.number}`,
                url: `${SITE}/series/${post.slug}/${ch.slug}`,
                releasedAt: ch.createdAt ? new Date(ch.createdAt) : null,
            })),
        };
    },

    async getPages(chapter) {
        const q = `mangaPostId=${encodeURIComponent(chapter.sourceComicId)}&chapterId=${encodeURIComponent(chapter.sourceChapterId)}`;
        const data = await getJson(`${API}/chapter?${q}`, { minDelayMs: MIN_DELAY });
        return (data.chapter?.images || []).sort((a, b) => a.order - b.order).map(i => safeUrl(i.url));
    },
};
