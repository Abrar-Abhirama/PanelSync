import express from 'express';
import { Readable } from 'stream';
import { adapterForImage } from '../scraper/registry.js';

const router = express.Router();
const EXT_TYPES = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', avif: 'image/avif' };
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

// Image proxy: adds the Referer the source CDN expects. Only hosts declared by an adapter are allowed,
// and every redirect hop is checked again, so it cannot be pointed at internal addresses.
router.get('/', async (req, res) => {
    let url = typeof req.query.url === 'string' ? req.query.url : '';
    let adapter = adapterForImage(url);
    if (!adapter) return res.status(400).send('Image host not allowed');

    let upstream;
    try {
        for (let hop = 0; ; hop++) {
            upstream = await fetch(url, {
                headers: { Referer: adapter.referer, 'User-Agent': UA, Accept: 'image/avif,image/webp,image/*,*/*;q=0.8' },
                redirect: 'manual',
                signal: AbortSignal.timeout(20_000),
            });
            if (upstream.status < 300 || upstream.status >= 400) break;
            const next = new URL(upstream.headers.get('location') || '', url).toString();
            adapter = adapterForImage(next);
            if (!adapter || hop >= 3) return res.status(502).send('Redirect not allowed');
            url = next;
        }
    } catch (e) {
        return res.status(502).send(`Image fetch failed: ${e.name}`);
    }

    // Some CDNs label images application/octet-stream; trust the extension then, nothing else.
    let type = upstream.headers.get('content-type') || '';
    if (!type.startsWith('image/')) type = EXT_TYPES[new URL(url).pathname.split('.').pop().toLowerCase()] || '';
    if (!upstream.ok || !type) return res.status(502).send(`Upstream answered ${upstream.status}`);
    res.setHeader('Content-Type', type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const len = upstream.headers.get('content-length');
    if (len) res.setHeader('Content-Length', len);
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable'); // browser/CDN keep images a week
    Readable.fromWeb(upstream.body).on('error', () => res.destroy()).pipe(res);
});

export default router;
