'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '../../../../contexts/AuthContext';
import { api, img, chapterLabel, languageName } from '../../../../lib/api';
import Flag from '../../../../components/Flag';
import { saveGuestProgress } from '../../../../lib/guest';

type Chapter = {
  id: number; number: number; title: string | null; sourceUrl: string | null;
  comic: { id: number; title: string; coverUrl: string | null };
  source: { key: string; name: string };
  prevChapterId: number | null; nextChapterId: number | null;
  alternatives: { id: number; key: string; name: string; language: string }[];
  pages: string[];
  pageError: { type: string; message: string } | null;
};
type Mode = 'long_strip' | 'single_page';
const WIDTHS: [string, string][] = [['max-w-[500px]', 'Narrow'], ['max-w-[720px]', 'Medium'], ['w-full', 'Full']];

/** A page image that can be retried when the source CDN hiccups. `onFail` lets the reader re-fetch the page list
 *  (stored image URLs go stale when a source moves its CDN); new URLs remount this component with fresh state. */
function PageImage({ src, n, eager, onFail }: { src: string; n: number; eager: boolean; onFail: () => void }) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  return (
    <div data-page={n} className="reader-page w-full relative bg-gray-900/60 min-h-[300px] flex items-center justify-center">
      {failed ? (
        <button onClick={e => { e.stopPropagation(); setFailed(false); setAttempt(a => a + 1); }}
          className="relative z-40 my-20 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm">
          Page {n} failed to load. Tap to retry
        </button>
      ) : (
        <img
          key={attempt}
          src={img(src) + (attempt ? `&r=${attempt}` : '')}
          alt={`Page ${n}`}
          loading={eager ? 'eager' : 'lazy'}
          onError={() => { setFailed(true); onFail(); }}
          className="w-full h-auto"
        />
      )}
    </div>
  );
}

// Settings saved in this browser; read once when the reader mounts (never during server render).
const pref = (key: string, fallback: string) => (typeof window === 'undefined' ? fallback : localStorage.getItem(key) || fallback);

// Keyed by chapter so moving to another chapter starts with fresh state.
export default function ChapterReadingPage() {
  const params = useParams<{ id: string; chapterId: string }>();
  return <Reader key={params.chapterId} comicId={Number(params.id)} chapterId={Number(params.chapterId)} />;
}

function Reader({ comicId, chapterId }: { comicId: number; chapterId: number }) {
  const router = useRouter();
  const { user, token, isLoading: authLoading } = useAuth();

  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [error, setError] = useState('');
  const [allChapters, setAllChapters] = useState<{ id: number; number: number; title: string | null }[]>([]);
  const [showList, setShowList] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showUI, setShowUI] = useState(true);
  const [mode, setMode] = useState<Mode>(() => pref('reader_mode', 'long_strip') as Mode);
  const [direction, setDirection] = useState<'ltr' | 'rtl'>(() => (pref('reader_direction', 'ltr') === 'rtl' ? 'rtl' : 'ltr')); // rtl = manga order, single page only
  const [width, setWidth] = useState(() => pref('reader_image_width', 'max-w-[720px]'));
  const [page, setPage] = useState(0); // 0-based index of the page in view
  const [reported, setReported] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshed = useRef(false);

  // First broken image: ask the API for a fresh page list once. New URLs remount the images (they are keyed by src).
  const refreshPages = useCallback(() => {
    if (refreshed.current) return;
    refreshed.current = true;
    api<Chapter>(`/chapters/${chapterId}?refresh=1`)
      .then(ch => { if (ch.pages.length) setChapter(c => (c ? { ...c, pages: ch.pages } : c)); })
      .catch(() => {});
  }, [chapterId]);

  useEffect(() => {
    window.scrollTo(0, 0);
    api<Chapter>(`/chapters/${chapterId}`)
      .then(ch => {
        setChapter(ch);
        api<{ id: number; number: number; title: string | null }[]>(`/comics/${comicId}/chapters?source=${ch.source.key}`).then(setAllChapters).catch(() => {});
      })
      .catch(e => setError(e.status === 404 ? 'Chapter not found' : e.message));
  }, [chapterId, comicId]);

  // Save progress (debounced): account when logged in, localStorage for guests.
  useEffect(() => {
    if (!chapter || authLoading || !chapter.pages.length) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const pageNumber = page + 1;
      if (user && token) {
        api('/user/progress', { method: 'POST', body: { chapterId: chapter.id, pageNumber }, token }).catch(() => {});
      } else {
        saveGuestProgress({
          comicId, chapterId: chapter.id, chapterNumber: chapter.number, chapterTitle: chapter.title, pageNumber,
          readAt: new Date().toISOString(), comic: { title: chapter.comic.title, coverUrl: chapter.comic.coverUrl },
        });
      }
    }, 1500);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, [chapter, page, user, token, authLoading, comicId]);

  // Long strip: track which page is on screen.
  useEffect(() => {
    if (mode !== 'long_strip' || !chapter?.pages.length) return;
    const obs = new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) setPage(Number((e.target as HTMLElement).dataset.page) - 1);
    }, { rootMargin: '-45% 0px -45% 0px' });
    document.querySelectorAll('.reader-page').forEach(el => obs.observe(el));
    return () => obs.disconnect();
  }, [mode, chapter]);

  // Single page: preload the next three images.
  useEffect(() => {
    if (mode !== 'single_page' || !chapter) return;
    chapter.pages.slice(page + 1, page + 4).forEach(u => { new Image().src = img(u); });
  }, [mode, page, chapter]);

  const goChapter = useCallback((id: number | null) => { if (id) router.push(`/comic/${comicId}/chapter/${id}`); }, [router, comicId]);

  const forward = useCallback(() => {
    if (!chapter) return;
    if (mode === 'single_page') {
      if (page < chapter.pages.length - 1) { setPage(page + 1); window.scrollTo(0, 0); } else goChapter(chapter.nextChapterId);
    } else window.scrollBy({ top: window.innerHeight * 0.8, behavior: 'smooth' });
  }, [chapter, mode, page, goChapter]);

  const back = useCallback(() => {
    if (!chapter) return;
    if (mode === 'single_page') {
      if (page > 0) { setPage(page - 1); window.scrollTo(0, 0); } else goChapter(chapter.prevChapterId);
    } else window.scrollBy({ top: -window.innerHeight * 0.8, behavior: 'smooth' });
  }, [chapter, mode, page, goChapter]);

  // Right-to-left: the left side of the screen moves forward, like a printed manga.
  const rtl = mode === 'single_page' && direction === 'rtl';
  const onLeft = rtl ? forward : back;
  const onRight = rtl ? back : forward;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowRight' || e.key === 'd') onRight();
      else if (e.key === 'ArrowLeft' || e.key === 'a') onLeft();
      else if (e.key === ']') goChapter(chapter?.nextChapterId ?? null);
      else if (e.key === '[') goChapter(chapter?.prevChapterId ?? null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onLeft, onRight, goChapter, chapter]);

  const changeMode = (m: Mode) => { setMode(m); setPage(0); localStorage.setItem('reader_mode', m); };
  const changeWidth = (w: string) => { setWidth(w); localStorage.setItem('reader_image_width', w); };
  const changeDirection = (d: 'ltr' | 'rtl') => { setDirection(d); localStorage.setItem('reader_direction', d); };

  const report = async () => {
    const reason = window.prompt('What is wrong with this chapter? (missing pages, wrong chapter, broken images…)');
    if (!reason?.trim()) return;
    await api(`/chapters/${chapterId}/report`, { method: 'POST', body: { reason }, token }).then(() => setReported(true)).catch(e => alert(e.message));
  };

  if (error) {
    return (
      <main className="min-h-screen bg-black text-white flex flex-col items-center justify-center gap-4">
        <h1 className="text-2xl font-bold">{error}</h1>
        <Link href={`/comic/${comicId}`} className="text-accent hover:text-accent">← Back to comic</Link>
      </main>
    );
  }
  if (!chapter) {
    return <main className="min-h-screen bg-black text-white flex items-center justify-center"><p className="animate-pulse">Loading pages…</p></main>;
  }

  const total = chapter.pages.length;
  const btn = 'flex items-center justify-center py-2.5 rounded-lg text-sm font-medium transition-colors';
  const opt = (on: boolean) => `flex-1 py-2.5 rounded-lg text-sm font-medium ${on ? 'bg-accent text-white' : 'bg-white/5 text-gray-400 hover:bg-white/10'}`;

  return (
    <main className="min-h-screen bg-[#050505] text-white relative">
      {/* Tap zones: left = back, middle = toggle UI, right = forward */}
      <div className="fixed inset-0 z-30 flex" aria-hidden="true">
        <div className="w-[30%] h-full" onClick={onLeft} />
        <div className="w-[40%] h-full" onClick={() => setShowUI(v => !v)} />
        <div className="w-[30%] h-full" onClick={onRight} />
      </div>

      <div className={`pt-20 pb-28 flex flex-col items-center mx-auto bg-black min-h-screen ${width}`}>
        {total ? (
          mode === 'single_page' ? (
            <PageImage key={chapter.pages[page]} src={chapter.pages[page]} n={page + 1} eager onFail={refreshPages} />
          ) : (
            chapter.pages.map((src, i) => <PageImage key={src} src={src} n={i + 1} eager={i < 3} onFail={refreshPages} />)
          )
        ) : (
          <div className="relative z-40 mt-24 text-center p-6 bg-[#0a0a0c] border border-white/10 rounded-lg max-w-md">
            <h2 className="text-xl font-bold mb-2">Pages are not available</h2>
            <p className="text-gray-400 text-sm mb-5">{chapter.pageError?.message || 'The source returned no images for this chapter.'}</p>
            {chapter.alternatives.length > 0 && (
              <div className="flex flex-col gap-2 mb-4">
                <p className="text-sm text-gray-300">Read this chapter on another source:</p>
                {chapter.alternatives.map(a => (
                  <Link key={a.id} href={`/comic/${comicId}/chapter/${a.id}`} className="bg-accent hover:bg-accent-strong rounded-lg py-2 font-semibold text-white flex items-center justify-center gap-2"><Flag code={a.language} />{a.name}</Link>
                ))}
              </div>
            )}
            <button onClick={() => window.location.reload()} className="text-sm text-gray-400 hover:text-white underline">Try again</button>
          </div>
        )}

        {total > 0 && mode === 'long_strip' && (
          <div className="relative z-40 w-full p-6 flex flex-col items-center gap-3">
            {chapter.nextChapterId ? (
              <Link href={`/comic/${comicId}/chapter/${chapter.nextChapterId}`} className="w-full max-w-sm text-center bg-accent hover:bg-accent-strong rounded-md py-4 font-bold text-white">
                Next chapter →
              </Link>
            ) : (
              <p className="text-gray-400">You are all caught up on {chapter.source.name}.</p>
            )}
          </div>
        )}
      </div>

      {/* Top bar */}
      <div className={`fixed top-0 w-full z-50 bg-[#0a0a0c]/85 backdrop-blur-xl border-b border-white/5 transition-transform ${showUI ? '' : '-translate-y-full'}`}>
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-3">
          <Link href={`/comic/${comicId}`} className="text-gray-300 hover:text-accent shrink-0" aria-label="Back to comic">←</Link>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold truncate">{chapter.comic.title}</p>
            <p className="text-xs text-gray-400 truncate">{chapterLabel(chapter)} · {chapter.source.name}{total ? ` · ${page + 1}/${total}` : ''}</p>
          </div>
          {chapter.alternatives.length > 0 && (
            <select aria-label="Switch source" value="" onChange={e => goChapter(Number(e.target.value))}
              className="bg-white/5 border border-white/10 rounded-lg text-xs p-1.5 max-w-[120px]">
              <option value="">Source…</option>
              {chapter.alternatives.map(a => <option key={a.id} value={a.id}>{a.name} ({languageName(a.language)})</option>)}
            </select>
          )}
        </div>
        {total > 0 && <div className="h-0.5 bg-accent transition-all text-white" style={{ width: `${((page + 1) / total) * 100}%` }} />}
      </div>

      {/* Bottom bar */}
      <div className={`fixed bottom-0 w-full z-50 bg-[#0a0a0c]/85 backdrop-blur-xl p-3 border-t border-white/5 transition-transform ${showUI ? '' : 'translate-y-full'}`}>
        <div className="flex items-center gap-2 max-w-3xl mx-auto">
          <button onClick={() => goChapter(chapter.prevChapterId)} disabled={!chapter.prevChapterId} className={`${btn} px-4 bg-white/5 hover:bg-white/10 disabled:opacity-40`}>←<span className="hidden sm:inline">&nbsp;Prev</span></button>
          <button onClick={() => setShowList(true)} className={`${btn} flex-1 min-w-0 px-3 bg-white/5 hover:bg-white/10`}><span className="truncate">{chapterLabel(chapter)}</span> ▾</button>
          <button onClick={() => goChapter(chapter.nextChapterId)} disabled={!chapter.nextChapterId} className={`${btn} px-4 bg-accent hover:bg-accent-strong disabled:opacity-40 disabled:bg-white/5 text-white`}><span className="hidden sm:inline">Next&nbsp;</span>→</button>
          <button onClick={() => setShowSettings(true)} className={`${btn} px-3 bg-white/5 hover:bg-white/10`} aria-label="Reader settings">⚙</button>
        </div>
      </div>

      {showList && (
        <div className="fixed inset-0 z-[100] bg-black/80 flex justify-center items-end sm:items-center p-4" onClick={() => setShowList(false)}>
          <div className="bg-[#0a0a0c] border border-white/10 w-full max-w-md max-h-[70vh] rounded-lg flex flex-col" onClick={e => e.stopPropagation()} role="dialog" aria-label="Chapters">
            <div className="p-4 border-b border-white/10 flex justify-between items-center">
              <h3 className="font-bold text-accent">Chapters · {chapter.source.name}</h3>
              <button onClick={() => setShowList(false)} aria-label="Close" className="text-gray-400 hover:text-white">✕</button>
            </div>
            <div className="overflow-y-auto p-3 flex flex-col gap-1.5">
              {allChapters.map(c => (
                <Link key={c.id} href={`/comic/${comicId}/chapter/${c.id}`} onClick={() => setShowList(false)}
                  ref={c.id === chapter.id ? el => el?.scrollIntoView({ block: 'center' }) : undefined}
                  className={`p-3 rounded-md ${c.id === chapter.id ? 'bg-accent-soft text-accent' : 'bg-white/5 hover:bg-white/10 text-gray-300'}`}>
                  {chapterLabel(c)}
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}

      {showSettings && (
        <div className="fixed inset-0 z-[100] bg-black/80 flex justify-center items-end sm:items-center p-4" onClick={() => setShowSettings(false)}>
          <div className="bg-[#0a0a0c] border border-white/10 w-full max-w-sm rounded-lg p-5 flex flex-col gap-5" onClick={e => e.stopPropagation()} role="dialog" aria-label="Reader settings">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-accent">Reader settings</h3>
              <button onClick={() => setShowSettings(false)} aria-label="Close" className="text-gray-400 hover:text-white">✕</button>
            </div>
            <div>
              <p className="text-xs font-bold text-gray-400 mb-2">Reading mode</p>
              <div className="flex gap-2">
                <button onClick={() => changeMode('long_strip')} className={opt(mode === 'long_strip')}>Long strip</button>
                <button onClick={() => changeMode('single_page')} className={opt(mode === 'single_page')}>Single page</button>
              </div>
            </div>
            {mode === 'single_page' && (
              <div>
                <p className="text-xs font-bold text-gray-400 mb-2">Page direction</p>
                <div className="flex gap-2">
                  <button onClick={() => changeDirection('ltr')} className={opt(direction === 'ltr')}>Left → right</button>
                  <button onClick={() => changeDirection('rtl')} className={opt(direction === 'rtl')}>Right → left (manga)</button>
                </div>
              </div>
            )}
            <div>
              <p className="text-xs font-bold text-gray-400 mb-2">Image width</p>
              <div className="flex gap-2">
                {WIDTHS.map(([w, l]) => <button key={w} onClick={() => changeWidth(w)} className={opt(width === w)}>{l}</button>)}
              </div>
            </div>
            <p className="text-xs text-gray-500">Keys: ← → pages, [ ] chapters. Tap left/right edge to move, middle to hide bars.</p>
            <button onClick={report} disabled={reported} className="text-sm py-2.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-60">
              {reported ? 'Thanks, reported' : 'Report a problem with this chapter'}
            </button>
            {chapter.sourceUrl && <a href={chapter.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-gray-500 hover:text-gray-300 underline text-center">Open on {chapter.source.name}</a>}
          </div>
        </div>
      )}
    </main>
  );
}
