'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '../../contexts/AuthContext';
import { api, img, timeAgo, chapterLabel } from '../../lib/api';
import { useGuest } from '../../lib/guest';
import { getSourceOrder, preferSource } from '../../lib/prefs';
import Flag from '../../components/Flag';

type Source = { key: string; name: string; language: string; health: string; url: string | null; latestChapter: number | null; chapterCount: number };
type Chapter = { id: number; number: number; title: string | null; releasedAt: string | null; createdAt: string };
type Progress = { chapterId: number; chapterNumber: number } | null;
type Comic = {
  id: number; title: string; description: string | null; coverUrl: string | null; author: string | null; artist: string | null;
  rating: number | null; status: string | null; type: string | null; altTitles: string[]; genres: string[]; adult: boolean;
  latestChapter: number | null; lastChapterAt: string | null; sources: Source[];
};

// Keyed by id so every comic starts with fresh state.
export default function ComicPage() {
  const { id } = useParams<{ id: string }>();
  return <ComicDetail key={id} comicId={Number(id)} />;
}

function ComicDetail({ comicId }: { comicId: number }) {
  const { user, token, isLoading: authLoading, openLoginModal } = useAuth();
  const guest = useGuest();

  const [comic, setComic] = useState<Comic | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [source, setSource] = useState<string>('');
  const [loaded, setLoaded] = useState<{ source: string; list: Chapter[] } | null>(null);
  const [account, setAccount] = useState<{ progress: Progress; read: Set<number> } | null>(null);
  const [bookmarked, setBookmarked] = useState(false);
  const [ascending, setAscending] = useState(false);
  const [filter, setFilter] = useState('');
  const [syncing, setSyncing] = useState(true);
  const router = useRouter();

  const loadComic = () =>
    api<Comic>(`/comics/${comicId}`)
      .then(setComic)
      .catch(e => { if (e.status === 404) setNotFound(true); });

  useEffect(() => {
    loadComic();
    // Ghost sync: backend only hits the source if our copy is older than 30 min.
    api<{ newChapters: number; comicId: number }>(`/comics/${comicId}/sync`, { method: 'POST' })
      .then(r => {
        if (r.comicId && r.comicId !== comicId) router.replace(`/comic/${r.comicId}`); // merged into another comic during sync
        else if (r.newChapters) loadComic();
      })
      .catch(() => {})
      .finally(() => setSyncing(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comicId]);

  // Default source: the user's favourite that has this comic, else the best one.
  useEffect(() => {
    if (!comic || authLoading) return;
    getSourceOrder(token).then(order => setSource(prev => {
      const has = (k: string) => comic.sources.some(s => s.key === k);
      if (prev && has(prev)) return prev;
      return order.find(has) || comic.sources[0]?.key || '';
    }));
  }, [comic, token, authLoading]);

  useEffect(() => {
    if (!source) return;
    api<Chapter[]>(`/comics/${comicId}/chapters?source=${source}`)
      .then(list => setLoaded({ source, list }))
      .catch(() => setLoaded({ source, list: [] }));
  }, [comicId, source, comic?.latestChapter]);
  const chapters = loaded?.source === source ? loaded.list : null;

  useEffect(() => {
    if (!token) return;
    api<{ progress: Progress; readNumbers: number[] }>(`/user/comics/${comicId}`, { token })
      .then(d => setAccount({ progress: d.progress, read: new Set(d.readNumbers) }))
      .catch(() => {});
    api<number[]>('/bookmarks/ids', { token }).then(ids => setBookmarked(ids.includes(comicId))).catch(() => {});
  }, [comicId, token]);

  // Logged in: progress from the account; guest: from this browser.
  const guestEntry = guest.progress.find(e => e.comicId === comicId);
  const progress: Progress = user ? account?.progress ?? null : guestEntry ? { chapterId: guestEntry.chapterId, chapterNumber: guestEntry.chapterNumber } : null;
  const read = useMemo(() => (user ? account?.read ?? new Set<number>() : new Set(guest.read[comicId] || [])), [user, account, guest, comicId]);

  const pickSource = (key: string) => {
    setSource(key);
    preferSource(key, token);
  };

  const toggleBookmark = async () => {
    if (!user || !token) return openLoginModal();
    const r = await api<{ bookmarked: boolean }>('/bookmarks/toggle', { method: 'POST', body: { comicId }, token }).catch(() => null);
    if (r) setBookmarked(r.bookmarked);
  };

  const shown = useMemo(() => {
    let list = chapters || [];
    if (filter.trim()) list = list.filter(c => String(c.number).startsWith(filter.trim()) || c.title?.toLowerCase().includes(filter.toLowerCase()));
    return ascending ? [...list].reverse() : list;
  }, [chapters, filter, ascending]);

  // Continue: the progress chapter on this source (matched by number), else the first chapter.
  const first = chapters?.[chapters.length - 1];
  const resume = progress && chapters?.find(c => c.number === progress.chapterNumber);
  const nextUnread = progress && chapters ? [...chapters].reverse().find(c => c.number > progress.chapterNumber) : null;

  if (notFound) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center text-ink">
        <h1 className="text-3xl font-bold mb-4">Comic not found</h1>
        <Link href="/" className="text-accent hover:text-accent">← Back to library</Link>
      </main>
    );
  }
  if (!comic) {
    return <main className="min-h-screen flex items-center justify-center"><div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-accent" /></main>;
  }

  const current = comic.sources.find(s => s.key === source);
  const chip = 'text-sm text-muted';

  return (
    <main className="min-h-screen">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-24">
        <div className="flex flex-col md:flex-row gap-8 mb-10">
          <div className="relative w-48 md:w-60 aspect-[2/3] self-center md:self-start overflow-hidden rounded-md ring-1 ring-line bg-surface">
            <img src={img(comic.coverUrl)} alt="" className={`w-full h-full object-cover ${comic.adult ? 'nsfw' : ''}`} />
            {comic.adult && <span className="nsfw-label absolute inset-0 grid place-items-center text-white font-bold drop-shadow">18+</span>}
          </div>

          <div className="flex flex-col flex-1 min-w-0">
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight mb-2 leading-tight">{comic.title}</h1>
            {comic.altTitles?.length > 0 && <p className="text-muted text-sm mb-3 line-clamp-1">{comic.altTitles.join(' · ')}</p>}

            <div className="flex flex-wrap gap-x-4 gap-y-1 mb-4">
              {comic.rating != null && <span className={chip}>★ {comic.rating.toFixed(2)}</span>}
              {comic.status && <span className={chip}>{comic.status}</span>}
              {comic.type && <span className={chip}>{comic.type}</span>}
              {comic.latestChapter != null && <span className={chip}>Ch. {comic.latestChapter}</span>}
              {comic.lastChapterAt && <span className={chip}>Updated {timeAgo(comic.lastChapterAt)}</span>}
            </div>

            {(comic.author || comic.artist) && (
              <p className="text-sm text-muted mb-3">
                {comic.author && <>Story by <span className="text-ink">{comic.author}</span></>}
                {comic.artist && comic.artist !== comic.author && <> · Art by <span className="text-ink">{comic.artist}</span></>}
              </p>
            )}

            {comic.description && <p className="text-ink mb-4 leading-relaxed line-clamp-5">{comic.description}</p>}

            {comic.genres?.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-6">
                {comic.genres.map(g => (
                  <Link key={g} href={`/?genre=${encodeURIComponent(g)}`} className="bg-surface border border-line text-ink px-3 py-1 rounded-full text-xs font-semibold hover:text-accent hover:border-accent">{g}</Link>
                ))}
              </div>
            )}

            <div className="mt-auto flex flex-col sm:flex-row gap-3">
              {first && (
                <Link href={`/comic/${comicId}/chapter/${(resume || first).id}`}
                  className="flex-1 bg-accent hover:bg-accent-strong text-white font-bold py-3 px-6 rounded-md text-center">
                  {resume ? `Continue Ch. ${resume.number}` : 'Start reading'}
                </Link>
              )}
              {nextUnread && (
                <Link href={`/comic/${comicId}/chapter/${nextUnread.id}`} className="flex-1 bg-surface border border-accent text-accent hover:bg-line/60 font-bold py-3 px-6 rounded-md text-center">
                  Next: Ch. {nextUnread.number}
                </Link>
              )}
              <button onClick={toggleBookmark} aria-pressed={bookmarked}
                className={`flex-1 font-bold py-3 px-6 rounded-md border ${bookmarked ? 'bg-accent-soft border-accent text-accent' : 'bg-surface border-line hover:bg-line/60'}`}>
                {bookmarked ? '✓ Bookmarked' : '+ Bookmark'}
              </button>
            </div>
          </div>
        </div>

        {/* Source picker */}
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <span className="text-sm text-muted mr-1">Read on:</span>
          {comic.sources.map(s => (
            <button key={s.key} onClick={() => pickSource(s.key)} aria-pressed={s.key === source}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full text-sm font-semibold border transition-colors ${s.key === source ? 'bg-accent border-accent text-white' : 'bg-surface border-line text-ink hover:border-accent'}`}>
              <Flag code={s.language} />
              {s.name} <span className="font-normal opacity-75">{s.chapterCount} ch</span>
              {s.health === 'BLOCKED' || s.health === 'BROKEN' ? <span className="ml-1" title="This source has problems right now">⚠</span> : null}
            </button>
          ))}
          {syncing && <span className="text-xs text-muted ml-2">checking for new chapters…</span>}
        </div>

        <div className="flex flex-wrap items-center gap-3 mb-4">
          <h2 className="text-2xl font-bold flex-1">Chapters</h2>
          <input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Go to chapter…" aria-label="Filter chapters"
            className="bg-surface border border-line rounded-lg px-3 py-2 text-sm w-40 focus:outline-none focus:border-accent" />
          <button onClick={() => setAscending(!ascending)} className="bg-surface border border-line rounded-lg px-3 py-2 text-sm hover:bg-line/60">
            {ascending ? 'Oldest first' : 'Newest first'}
          </button>
        </div>

        {chapters === null ? (
          <div className="h-40 rounded-md bg-surface animate-pulse" />
        ) : shown.length ? (
          <ul className="max-h-[640px] overflow-y-auto pr-1 custom-scrollbar grid gap-1.5 sm:grid-cols-2">
            {shown.map(c => {
              const isRead = read.has(c.number);
              const isCurrent = progress?.chapterNumber === c.number;
              return (
                <li key={c.id}>
                  <Link href={`/comic/${comicId}/chapter/${c.id}`}
                    className={`flex justify-between items-center gap-3 px-3.5 py-2.5 text-sm rounded-md border transition-colors ${isCurrent ? 'bg-accent-soft border-accent' : 'bg-surface border-line hover:border-accent'}`}>
                    <span className={`truncate ${isRead && !isCurrent ? 'text-muted' : 'text-ink font-medium'}`}>
                      {chapterLabel(c)}
                    </span>
                    <span className="text-xs text-muted whitespace-nowrap">
                      {isCurrent ? <span className="text-accent font-bold">Reading</span> : timeAgo(c.releasedAt || c.createdAt)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="bg-surface border border-line p-8 rounded-md text-center text-muted">
            {filter ? 'No chapter matches.' : 'No chapters yet. They are being fetched; check back in a minute.'}
          </p>
        )}
        {current?.url && (
          <p className="text-xs text-muted mt-4">Source: <a href={current.url} target="_blank" rel="noopener noreferrer" className="hover:text-muted underline">{current.name}</a></p>
        )}
      </div>
    </main>
  );
}
