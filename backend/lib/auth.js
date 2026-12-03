import jwt from 'jsonwebtoken';
import prisma from '../prismaClient.js';

const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 16) throw new Error('JWT_SECRET env var is missing or shorter than 16 chars');

export const signToken = user => jwt.sign({ id: user.id }, SECRET, { expiresIn: '30d' });

function userIdFrom(req) {
    const h = req.headers.authorization;
    if (!h?.startsWith('Bearer ')) return null;
    try {
        return jwt.verify(h.slice(7), SECRET).id;
    } catch {
        return null;
    }
}

/** Sets req.userId when a valid token is present; never rejects. */
export function optionalAuth(req, _res, next) {
    req.userId = userIdFrom(req);
    next();
}

export function requireAuth(req, res, next) {
    req.userId = userIdFrom(req);
    if (!req.userId) return res.status(401).json({ error: 'Login required' });
    next();
}

// Role is read from the DB, not the token, so demoting an admin takes effect at once.
export async function requireAdmin(req, res, next) {
    req.userId = userIdFrom(req);
    if (!req.userId) return res.status(401).json({ error: 'Login required' });
    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { role: true } });
    if (user?.role !== 'ADMIN') return res.status(403).json({ error: 'Admin only' });
    next();
}
