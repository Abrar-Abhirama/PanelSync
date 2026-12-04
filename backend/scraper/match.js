// Keep in sync with the SQL in prisma/migrations/*_multi_source (lower + non-alnum -> space).
export function normalizeTitle(title) {
    return String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function matchKeys(title, altTitles = []) {
    return [...new Set([title, ...altTitles].map(normalizeTitle).filter(k => k.length >= 3))];
}

/** "2026-12-02T17:54:56Z", "Dec 2, 2026", "16 hours ago" -> Date | null */
export function parseDate(text, now = new Date()) {
    if (!text) return null;
    const s = String(text).trim().toLowerCase();
    const rel = s.match(/^(\d+|an?|one)\s+(second|minute|min|hour|day|week|month|year)s?\s+ago$/);
    if (rel) {
        const n = /^\d+$/.test(rel[1]) ? Number(rel[1]) : 1;
        const ms = { second: 1e3, minute: 6e4, min: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6 }[rel[2]];
        return new Date(now.getTime() - n * ms);
    }
    if (s === 'today' || s === 'just now') return now;
    if (s === 'yesterday') return new Date(now.getTime() - 864e5);
    const d = new Date(text);
    return isNaN(d.getTime()) ? null : d;
}

/** One spelling per genre across sites: "School_life", "school life" -> "School Life"; "Sci-fi" -> "Sci-Fi".
 *  Same rule as the SQL in migration 20261204000300_normalize_genres. */
export const normalizeGenre = g => g.replace(/_/g, ' ').trim().replace(/\s+/g, ' ').replace(/(^|[ -])(\S)/g, (_, p, c) => p + c.toUpperCase());
export const mergeGenres = (...lists) => [...new Set(lists.flat().filter(Boolean).map(normalizeGenre).filter(Boolean))];
