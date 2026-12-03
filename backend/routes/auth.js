import express from 'express';
import bcrypt from 'bcryptjs';
import prisma from '../prismaClient.js';
import { signToken, requireAuth } from '../lib/auth.js';
import { HttpError, rateLimit } from '../lib/http.js';

const router = express.Router();
const limiter = rateLimit({ windowMs: 60_000, max: 10 });
const publicUser = u => ({ id: u.id, username: u.username, role: u.role });

export function checkUsername(username) {
    if (typeof username !== 'string' || !/^[a-zA-Z0-9_]{3,30}$/.test(username)) {
        throw new HttpError(400, 'Username must be 3-30 letters, numbers or _');
    }
}

export function checkPassword(password) {
    if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
        throw new HttpError(400, 'Password must be at least 8 characters');
    }
}

router.post('/register', limiter, async (req, res) => {
    const { username, password } = req.body || {};
    checkUsername(username);
    checkPassword(password);
    try {
        const user = await prisma.user.create({ data: { username, password: await bcrypt.hash(password, 10) } });
        res.json({ token: signToken(user), user: publicUser(user) });
    } catch (e) {
        if (e.code === 'P2002') throw new HttpError(400, 'Username already taken');
        throw e;
    }
});

router.post('/login', limiter, async (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string') throw new HttpError(400, 'Username and password are required');
    const user = await prisma.user.findUnique({ where: { username } });
    if (!user || !(await bcrypt.compare(password, user.password))) throw new HttpError(401, 'Wrong username or password');
    res.json({ token: signToken(user), user: publicUser(user) });
});

router.get('/me', requireAuth, async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) throw new HttpError(401, 'User no longer exists');
    res.json(publicUser(user));
});

router.put('/password', requireAuth, limiter, async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user || typeof currentPassword !== 'string' || !(await bcrypt.compare(currentPassword, user.password))) {
        throw new HttpError(400, 'Current password is wrong');
    }
    checkPassword(newPassword);
    await prisma.user.update({ where: { id: user.id }, data: { password: await bcrypt.hash(newPassword, 10) } });
    res.json({ ok: true });
});

export default router;
