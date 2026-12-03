// Small request helpers shared by routes.

export class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

/** Positive integer from a param/query value, or a 400. */
export function intParam(value, name = 'id') {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1) throw new HttpError(400, `Invalid ${name}`);
    return n;
}

export function clampInt(value, def, min, max) {
    const n = parseInt(value, 10);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

// shortcut: in-memory counters, correct for a single API process; move to Redis if the API is scaled out.
export function rateLimit({ windowMs, max }) {
    const hits = new Map();
    setInterval(() => {
        const now = Date.now();
        for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    }, windowMs).unref();
    return (req, res, next) => {
        const now = Date.now();
        const h = hits.get(req.ip);
        if (!h || h.reset < now) hits.set(req.ip, { count: 1, reset: now + windowMs });
        else if (++h.count > max) return res.status(429).json({ error: 'Too many requests, try again later' });
        next();
    };
}
