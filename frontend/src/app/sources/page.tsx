'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, timeAgo, languageName } from '../lib/api';
import Flag from '../components/Flag';

type Source = { key: string; name: string; language: string; health: string; lastOkAt: string | null; comics: number };
const HEALTH: Record<string, [string, string]> = {
  OK: ['text-green-700 dark:text-green-400', 'Working'],
  BLOCKED: ['text-amber-700 dark:text-amber-400', 'Temporarily blocked'],
  BROKEN: ['text-red-700 dark:text-red-400', 'Having problems'],
  UNKNOWN: ['text-muted', 'Not checked yet'],
};

export default function SourcesPage() {
  const [sources, setSources] = useState<Source[] | null>(null);
  useEffect(() => { api<Source[]>('/sources').then(setSources).catch(() => setSources([])); }, []);

  return (
    <main className="min-h-screen bg-paper text-ink pt-8">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pb-16">
        <h1 className="text-3xl font-bold mb-2">Sources</h1>
        <p className="text-muted mb-8">Sites we read from. The same comic on several sites shows up once; pick the site on the comic page.</p>
        <ul className="grid gap-3">
          {(sources || []).map(s => {
            const [color, label] = HEALTH[s.health] || HEALTH.UNKNOWN;
            return (
              <li key={s.key}>
                <Link href={`/?source=${s.key}`} className="flex items-center gap-4 bg-surface border border-line hover:border-accent rounded-lg p-5">
                  <div className="flex-1">
                    <p className="flex items-center gap-2 text-lg font-bold"><Flag code={s.language} decorative />{s.name} <span className="text-sm font-normal text-muted">{languageName(s.language)}</span></p>
                    <p className="text-sm text-muted">{s.comics.toLocaleString()} comics{s.lastOkAt && ` · checked ${timeAgo(s.lastOkAt)}`}</p>
                  </div>
                  <span className={`text-sm font-semibold ${color}`}>● {label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </main>
  );
}
