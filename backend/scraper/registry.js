import asura from './sources/asura.js';
import vortex from './sources/vortex.js';
import mangadex from './sources/mangadex.js';
import komikindo from './sources/komikindo.js';
import flame from './sources/flame.js';
import kiryuu from './sources/kiryuu.js';

// Add a site: write scraper/sources/<key>.js, list it here, insert a Source row (admin or migration).
export const adapters = { asura, vortex, mangadex, komikindo, flame, kiryuu };

export function adapterFor(key) {
    const a = adapters[key];
    if (!a) throw new Error(`No adapter for source "${key}"`);
    return a;
}

const hostMatches = (host, allowed) => host === allowed || host.endsWith(`.${allowed}`);

/** The adapter whose image hosts include this URL's host, or null. Used by the image proxy. */
export function adapterForImage(url) {
    let u;
    try { u = new URL(url); } catch { return null; }
    if (u.protocol !== 'https:') return null;
    return Object.values(adapters).find(a =>
        a.imageHosts.some(h => hostMatches(u.hostname, h)) || a.allowsImageHost?.(u.hostname)) || null;
}
