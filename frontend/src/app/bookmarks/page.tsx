'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '../contexts/AuthContext';
import { api, type ComicCard as Comic } from '../lib/api';
import ComicCard from '../components/ComicCard';

type Bookmark = Comic & { progress: { chapterNumber: number } | null; hasNew: boolean };

function Bookmarks() {
  const { user, token, isLoading, openLoginModal } = useAuth();
  const [server, setServer] = useState<Bookmark[] | null>(null);
  const items = token ? server : [];
  const searchParams = useSearchParams();
  const [onlyNew, setOnlyNew] = useState(searchParams.get('new') === '1');

  useEffect(() => {
    if (!token) return;
    api<Bookmark[]>('/bookmarks', { token }).then(setServer).catch(() => setServer([]));
  }, [token]);

  const shown = (items || []).filter(b => !onlyNew || b.hasNew);
  const newCount = (items || []).filter(b => b.hasNew).length;

  return (
    <main className="min-h-screen bg-[#0a0a0c] text-white pt-28 md:pt-24">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-16">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-8">
          <div>
            <h1 className="text-3xl font-bold">Bookmarks</h1>
            {items && user && <p className="text-gray-400 text-sm mt-1">{items.length} saved · {newCount} with new chapters</p>}
          </div>
          {user && newCount > 0 && (
            <button onClick={() => setOnlyNew(!onlyNew)} aria-pressed={onlyNew}
              className={`px-4 py-2 rounded-full text-sm font-semibold border ${onlyNew ? 'bg-emerald-600 border-emerald-500' : 'bg-white/5 border-white/10'}`}>
              Only new chapters
            </button>
          )}
        </div>

        {!isLoading && !user ? (
          <div className="text-center py-20 bg-white/5 rounded-2xl border border-white/10">
            <p className="text-gray-300 mb-4">Log in to save comics and get notified of new chapters.</p>
            <button onClick={openLoginModal} className="bg-emerald-600 hover:bg-emerald-500 px-6 py-3 rounded-xl font-bold">Log in</button>
          </div>
        ) : items === null ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-5">
            {Array.from({ length: 6 }).map((_, i) => <div key={i} className="aspect-[2/3] rounded-xl bg-white/5 animate-pulse" />)}
          </div>
        ) : shown.length ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-5 gap-y-8">
            {shown.map(b => (
              <ComicCard key={b.id} comic={b}
                badge={b.hasNew && <span className="absolute bottom-2 left-2 bg-emerald-500 text-black text-[10px] font-black px-2 py-0.5 rounded">NEW</span>}
                footer={
                  <p className="text-xs text-gray-400 mt-1">
                    {b.progress ? `Read ${b.progress.chapterNumber} / ${b.latestChapter ?? '?'}` : `Not started · ${b.latestChapter ?? 0} ch`}
                  </p>
                }
              />
            ))}
          </div>
        ) : (
          <p className="text-center py-20 text-gray-400 bg-white/5 rounded-2xl border border-white/10">
            {onlyNew ? 'No new chapters in your bookmarks.' : 'No bookmarks yet. Tap “Bookmark” on a comic to save it.'}
          </p>
        )}
      </div>
    </main>
  );
}

export default function BookmarksPage() {
  return <Suspense fallback={null}><Bookmarks /></Suspense>;
}
