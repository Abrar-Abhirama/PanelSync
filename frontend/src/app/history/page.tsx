'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../contexts/AuthContext';
import { api, img, timeAgo, errorMessage, type RecentRead } from '../lib/api';
import { useGuest, clearGuest } from '../lib/guest';

type Row = { comicId: number; chapterId: number; chapterNumber: number; pageNumber: number; when: string; title: string; coverUrl: string | null; latestChapter?: number | null };

export default function HistoryPage() {
  const { user, token, isLoading } = useAuth();
  const guest = useGuest();
  const [server, setServer] = useState<Row[] | null>(null);

  useEffect(() => {
    if (!token) return;
    api<RecentRead[]>('/user/recent?limit=100', { token })
      .then(data => setServer(data.map(r => ({ ...r, comicId: r.comic.id, title: r.comic.title, coverUrl: r.comic.coverUrl, latestChapter: r.comic.latestChapter, when: r.updatedAt }))))
      .catch(() => setServer([]));
  }, [token]);

  const rows: Row[] | null = isLoading ? null
    : user ? server
    : guest.progress.map(e => ({ ...e, when: e.readAt, title: e.comic.title, coverUrl: e.comic.coverUrl }));

  const clear = async () => {
    if (!window.confirm('Delete your whole reading history? This cannot be undone.')) return;
    if (token) {
      try {
        await api('/user/history', { method: 'DELETE', token });
      } catch (e) {
        return alert(errorMessage(e));
      }
      setServer([]);
    } else clearGuest();
  };

  return (
    <main className="min-h-screen bg-paper text-ink pt-8">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pb-16">
        <div className="flex items-end justify-between mb-8 gap-3">
          <div>
            <h1 className="text-3xl font-bold">History</h1>
            {!user && <p className="text-muted text-sm mt-1">Saved in this browser. Log in to keep it on every device.</p>}
          </div>
          {rows && rows.length > 0 && (
            <button onClick={clear} className="text-sm text-red-700 dark:text-red-400 hover:text-red-700 dark:hover:text-red-400 border border-red-500/30 px-4 py-2 rounded-lg">Clear history</button>
          )}
        </div>

        {rows === null ? (
          <div className="h-40 rounded-md bg-surface animate-pulse" />
        ) : rows.length ? (
          <ul className="flex flex-col gap-3">
            {rows.map(r => (
              <li key={r.comicId}>
                <Link href={`/comic/${r.comicId}/chapter/${r.chapterId}`} className="flex gap-4 items-center bg-surface border border-line hover:border-accent rounded-md p-3">
                  <img src={img(r.coverUrl)} alt="" className="w-14 h-20 object-cover rounded-lg bg-surface shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold truncate">{r.title}</p>
                    <p className="text-sm text-accent">Chapter {r.chapterNumber} · page {r.pageNumber}</p>
                    {r.latestChapter != null && r.latestChapter > r.chapterNumber && (
                      <p className="text-xs text-muted">{Math.round((r.latestChapter - r.chapterNumber) * 10) / 10} chapters behind</p>
                    )}
                  </div>
                  <span className="text-xs text-muted shrink-0">{timeAgo(r.when)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-center py-20 text-muted bg-surface rounded-lg border border-line">Nothing read yet.</p>
        )}
      </div>
    </main>
  );
}
