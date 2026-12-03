// Live smoke test: one listing page, one comic, one chapter per source, all validated.
// Usage: npm run check:sources [-- asura vortex]. Exit code 1 when any source fails (input for CI / auto-fix).
import { adapters } from './registry.js';
import { validateListing, validateComic, validatePages } from './validate.js';

const keys = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(adapters);
let failed = 0;
for (const key of keys) {
    const a = adapters[key];
    try {
        const list = validateListing(await a.browse(1));
        const comic = validateComic(await a.getComic(list[0].sourceComicId));
        const ch = comic.chapters[comic.chapters.length - 1];
        const pages = validatePages(await a.getPages({ sourceComicId: list[0].sourceComicId, sourceChapterId: ch.sourceChapterId, url: ch.url }));
        console.log(`OK    ${key}: ${list.length} listed, "${comic.title}" ${comic.chapters.length} chapters, ${pages.length} pages`);
    } catch (e) {
        failed++;
        console.log(`FAIL  ${key}: ${e.type || 'ERROR'} ${e.message}`);
    }
}
process.exit(failed ? 1 : 0);
