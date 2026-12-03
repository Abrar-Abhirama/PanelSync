import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import comicsRouter from './routes/comics.js';
import chaptersRouter from './routes/chapters.js';
import sourcesRouter from './routes/sources.js';
import authRouter from './routes/auth.js';
import bookmarksRouter from './routes/bookmarks.js';
import userRouter from './routes/user.js';
import proxyRouter from './routes/proxy.js';
import adminRouter from './routes/admin.js';

const app = express();
app.set('trust proxy', 1); // behind nginx / Next rewrites: req.ip is the real client
// Same-origin through the /api proxy needs no CORS; set CORS_ORIGIN only if the frontend lives elsewhere.
if (process.env.CORS_ORIGIN) app.use(cors({ origin: process.env.CORS_ORIGIN.split(',') }));
app.use(express.json({ limit: '200kb' }));

app.use('/api/comics', comicsRouter);
app.use('/api/chapters', chaptersRouter);
app.use('/api/sources', sourcesRouter);
app.use('/api/auth', authRouter);
app.use('/api/bookmarks', bookmarksRouter);
app.use('/api/user', userRouter);
app.use('/api/proxy', proxyRouter);
app.use('/api/admin', adminRouter);
app.get('/api/health', (_req, res) => res.json({ status: 'OK' }));

app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
// Express 5 forwards rejected promises here.
app.use((err, req, res, _next) => {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    console.error(`[api] ${req.method} ${req.originalUrl}`, err);
    res.status(500).json({ error: 'Something went wrong' });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, err => {
    if (err) throw err; // Express 5 passes EADDRINUSE here instead of throwing
    console.log(`API on http://localhost:${PORT}`);
});
