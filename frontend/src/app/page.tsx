'use client';

import { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { useAuth } from './contexts/AuthContext';
import { api, img, timeAgo, languageName, type ComicCard as Comic, type SourceRef, type RecentRead, type Page, errorMessage } from './lib/api';
import { useGuest } from './lib/guest';
import ComicCard from './components/ComicCard';
import Flag from './components/Flag';

type Recent = { comicId: number; chapterId: number; chapterNumber: number; chapterTitle: string | null; updatedAt: string; title: string; coverUrl: string | null };

const SORTS = [['latest', 'Latest update'], ['popular', 'Popular'], ['rating', 'Top rated'], ['new', 'Newly added'], ['title', 'A–Z']];
const STATUSES = ['Ongoing', 'Completed', 'Hiatus'];
const TYPES = ['Manhwa', 'Manga', 'Manhua'];
const select = 'min-w-0 bg-surface border border-line text-ink text-sm rounded-lg p-2.5 outline-none cursor-pointer hover:border-accent focus:border-accent';

function ContinueReading() {
  const { user, token } = useAuth();
  const guest = useGuest();
  const [server, setServer] = useState<Recent[]>([]);

  useEffect(() => {
    if (!token) return;
    api<RecentRead[]>('/user/recent?limit=15', { token })
      .then(rows => setServer(rows.map(r => ({ ...r, comicId: r.comic.id, title: r.comic.title, coverUrl: r.comic.coverUrl }))))
      .catch(() => {});
  }, [token]);

  const items: Recent[] = user
    ? server
    : guest.progress.slice(0, 15).map(e => ({ ...e, updatedAt: e.readAt, title: e.comic.title, coverUrl: e.comic.coverUrl }));

  if (!items.length) return null;
  return (
    <section className="mb-12">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-2xl font-bold text-ink">Continue Reading</h2>
        <Link href="/history" className="text-accent hover:text-accent text-sm font-bold">View all →</Link>
      </div>
      <div className="flex overflow-x-auto gap-4 pb-4 snap-x custom-scrollbar-x">
        {items.map(r => (
          <Link key={r.comicId} href={`/comic/${r.comicId}/chapter/${r.chapterId}`}
            className="snap-start shrink-0 w-[260px] flex gap-3 bg-surface border border-line hover:border-accent rounded-md p-3 transition-colors items-center">
            <img src={img(r.coverUrl)} alt="" className="w-14 h-20 shrink-0 rounded-lg object-cover bg-surface" />
            <div className="min-w-0">
              <h3 className="font-bold text-ink text-sm line-clamp-2">{r.title}</h3>
              <p className="text-accent text-xs font-semibold mt-1">Ch. {r.chapterNumber}</p>
              <p className="text-muted text-xs">{timeAgo(r.updatedAt)}</p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

function Trending() {
  const [items, setItems] = useState<Comic[]>([]);
  useEffect(() => { api<Comic[]>('/comics/trending?limit=12').then(setItems).catch(() => {}); }, []);
  if (!items.length) return null;
  return (
    <section className="mb-12">
      <h2 className="text-2xl font-bold text-ink mb-4">Trending this week</h2>
      <div className="flex overflow-x-auto gap-4 pb-4 snap-x custom-scrollbar-x">
        {items.map(c => <div key={c.id} className="snap-start shrink-0 w-36"><ComicCard comic={c} /></div>)}
      </div>
    </section>
  );
}

function Library() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const page = parseInt(searchParams.get('page') || '1');
  const q = searchParams.get('q') || '';
  const genre = searchParams.get('genre') || '';
  const sort = searchParams.get('sort') || 'latest';
  const status = searchParams.get('status') || '';
  const type = searchParams.get('type') || '';
  const lang = searchParams.get('lang') || '';
  const selectedSources = (searchParams.get('source') || '').split(',').filter(Boolean);

  const [sources, setSources] = useState<SourceRef[]>([]);
  const [genres, setGenres] = useState<string[]>([]);
  const query = searchParams.toString();
  const [result, setResult] = useState<{ query: string; page?: Page<Comic>; error?: string } | null>(null);
  const loading = result?.query !== query;
  const comics = result?.page?.data || [];
  const meta = result?.page?.meta || null;
  const error = result?.error || '';

  useEffect(() => {
    api<SourceRef[]>('/sources').then(setSources).catch(() => {});
    api<string[]>('/comics/genres').then(setGenres).catch(() => {});
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(query);
    params.set('limit', '24');
    api<Page<Comic>>(`/comics?${params}`)
      .then(page => setResult({ query, page }))
      .catch(e => setResult({ query, error: errorMessage(e) }));
  }, [query]);

  const setParam = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value); else params.delete(key);
    if (key !== 'page') params.delete('page');
    router.push(`/?${params}`);
  };
  const languages = [...new Set(sources.map(s => s.language))];
  const shownSources = lang ? sources.filter(s => s.language === lang) : sources;
  const setLang = (value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set('lang', value); else params.delete('lang');
    params.delete('source'); // a picked source may not exist in the new language
    params.delete('page');
    router.push(`/?${params}`);
  };
  const toggleSource = (key: string) => {
    const next = selectedSources.includes(key) ? selectedSources.filter(s => s !== key) : [...selectedSources, key];
    setParam('source', next.join(','));
  };

  const heading = q ? `Results for “${q}”` : genre ? `${genre.split(',').join(' + ')} comics` : 'Latest Updates';

  return (
    <>
      {!q && !genre && page === 1 && <><ContinueReading /><Trending /></>}

      <div className="mb-6 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h1 className="text-3xl font-bold text-ink">{heading}</h1>
            {meta && <p className="text-muted text-sm mt-1">{meta.total.toLocaleString()} comics</p>}
          </div>
        </div>
        {languages.length > 1 && (
          <div role="group" aria-label="Language" className="inline-flex self-start rounded-md border border-line bg-surface p-0.5">
            {['', ...languages].map(l => (
              <button key={l || 'all'} onClick={() => setLang(l)} aria-pressed={lang === l}
                className={`flex items-center gap-1.5 px-3 py-1 rounded text-sm font-semibold ${lang === l ? 'bg-accent text-white' : 'text-muted hover:text-ink'}`}>
                {l && <Flag code={l} decorative />}
                {l ? languageName(l) : 'All languages'}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2 items-center">
          <button onClick={() => setParam('source', '')}
            className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors ${!selectedSources.length ? 'bg-accent border-accent text-white' : 'bg-surface border-line text-ink hover:border-accent'}`}>
            All sources
          </button>
          {shownSources.map(s => (
            <button key={s.key} onClick={() => toggleSource(s.key)} aria-pressed={selectedSources.includes(s.key)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors ${selectedSources.includes(s.key) ? 'bg-accent border-accent text-white' : 'bg-surface border-line text-ink hover:border-accent'}`}>
              <Flag code={s.language} />
              {s.name}
            </button>
          ))}
          <div className="grid grid-cols-2 w-full gap-2 sm:flex sm:w-auto sm:ml-auto">
            <select aria-label="Sort" className={select} value={sort} onChange={e => setParam('sort', e.target.value === 'latest' ? '' : e.target.value)}>
              {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <select aria-label="Genre" className={select} value={genre} onChange={e => setParam('genre', e.target.value)}>
              <option value="">Any genre</option>
              {genre && !genres.includes(genre) && <option value={genre}>{genre}</option>}
              {genres.map(g => <option key={g}>{g}</option>)}
            </select>
            <select aria-label="Status" className={select} value={status} onChange={e => setParam('status', e.target.value)}>
              <option value="">Any status</option>
              {STATUSES.map(s => <option key={s}>{s}</option>)}
            </select>
            <select aria-label="Type" className={select} value={type} onChange={e => setParam('type', e.target.value)}>
              <option value="">Any type</option>
              {TYPES.map(s => <option key={s}>{s}</option>)}
            </select>
          </div>
        </div>
      </div>

      {error && !loading ? (
        <p className="text-center py-20 text-red-700 dark:text-red-400">{error}</p>
      ) : loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-5">
          {Array.from({ length: 12 }).map((_, i) => <div key={i} className="aspect-[2/3] rounded-md bg-surface animate-pulse" />)}
        </div>
      ) : comics.length ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-5 gap-y-8">
            {comics.map(c => <ComicCard key={c.id} comic={c} />)}
          </div>
          {meta && meta.totalPages > 1 && (
            <nav className="flex justify-center items-center gap-4 mt-12" aria-label="Pagination">
              <button onClick={() => setParam('page', String(page - 1))} disabled={page <= 1}
                className="px-5 py-2 bg-surface hover:bg-line/60 disabled:opacity-40 rounded-md border border-line">← Prev</button>
              <span className="text-muted text-sm">Page {page} of {meta.totalPages}</span>
              <button onClick={() => setParam('page', String(page + 1))} disabled={page >= meta.totalPages}
                className="px-5 py-2 bg-accent hover:bg-accent-strong disabled:opacity-40 rounded-md text-white">Next →</button>
            </nav>
          )}
        </>
      ) : (
        <div className="text-center py-20 bg-surface rounded-lg border border-line">
          <p className="text-ink text-lg mb-2">No comics found.</p>
          <p className="text-muted text-sm">Try another title or remove some filters.</p>
        </div>
      )}
    </>
  );
}

export default function Home() {
  return (
    <main className="min-h-screen bg-paper text-ink pt-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-16">
        <Suspense fallback={null}>
          <Library />
        </Suspense>
      </div>
    </main>
  );
}
