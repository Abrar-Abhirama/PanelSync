import { spawn } from 'child_process';

export class ScrapeError extends Error {
    // type: BLOCKED (Cloudflare/403/429) | NETWORK | HTTP | PARSE
    constructor(type, message, status = null) {
        super(message);
        this.type = type;
        this.status = status;
    }
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const CHALLENGE = /Just a moment\.\.\.|cf-chl|challenge-platform|Attention Required! \| Cloudflare/i;

// shortcut: throttle is per process (API and worker each keep their own), fine for 1 API + 1 worker.
const nextSlot = new Map();
async function throttle(host, minDelayMs) {
    const now = Date.now();
    const at = Math.max(now, nextSlot.get(host) || 0);
    nextSlot.set(host, at + minDelayMs);
    if (at > now) await new Promise(r => setTimeout(r, at - now));
}

// curl, not Node fetch: Cloudflare blocks Node's TLS fingerprint on the VPS.
// Exported on an object so tests can swap it for fixtures.
export const transport = { curl };
function curl(url, headers) {
    const args = ['-s', '-g', '-L', '--compressed', '--max-time', '30', '-w', '\n%{http_code}', '-A', UA];
    for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`);
    args.push('--', url); // "--" so a url can never be read as a flag
    return new Promise((resolve, reject) => {
        const p = spawn('curl', args);
        const out = [];
        let err = '';
        p.stdout.on('data', c => out.push(c));
        p.stderr.on('data', c => { err += c; });
        p.on('error', e => reject(new ScrapeError('NETWORK', `curl failed to start: ${e.message}`)));
        p.on('close', code => {
            if (code !== 0) return reject(new ScrapeError('NETWORK', `curl exit ${code} ${err}`.trim()));
            const text = Buffer.concat(out).toString('utf8');
            const cut = text.lastIndexOf('\n');
            resolve({ status: Number(text.slice(cut + 1)), body: text.slice(0, cut) });
        });
    });
}

/** GET a page. Throws ScrapeError; never returns a Cloudflare challenge as content. */
export async function get(url, { minDelayMs = 1000, headers = {}, retries = 2 } = {}) {
    const host = new URL(url).host;
    for (let attempt = 0; ; attempt++) {
        await throttle(host, minDelayMs);
        try {
            const { status, body } = await transport.curl(url, { 'Accept-Language': 'en-US,en;q=0.9', ...headers });
            if (status === 403 || status === 429 || status === 503 || CHALLENGE.test(body.slice(0, 5000))) {
                throw new ScrapeError('BLOCKED', `Blocked (${status}) at ${url}`, status);
            }
            if (status < 200 || status >= 300) throw new ScrapeError('HTTP', `HTTP ${status} at ${url}`, status);
            return body;
        } catch (e) {
            // Retrying a block only digs deeper; 4xx will not change either.
            const retryable = e.type === 'NETWORK' || (e.type === 'HTTP' && e.status >= 500);
            if (!retryable || attempt >= retries) throw e;
            await new Promise(r => setTimeout(r, 3000 * (attempt + 1)));
        }
    }
}

export async function getJson(url, opts = {}) {
    const body = await get(url, { ...opts, headers: { Accept: 'application/json', ...opts.headers } });
    try {
        return JSON.parse(body);
    } catch {
        throw new ScrapeError('PARSE', `Invalid JSON at ${url}`);
    }
}
