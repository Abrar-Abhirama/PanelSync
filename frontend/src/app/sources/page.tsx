'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, timeAgo } from '../lib/api';

type Source = { key: string; name: string; health: string; lastOkAt: string | null; comics: number };
const HEALTH: Record<string, [string, string]> = {
  OK: ['text-emerald-400', 'Working'],
  BLOCKED: ['text-amber-400', 'Temporarily blocked'],
  BROKEN: ['text-red-400', 'Having problems'],
  UNKNOWN: ['text-gray-400', 'Not checked yet'],
};

export default function SourcesPage() {
  const [sources, setSources] = useState<Source[] | null>(null);
  useEffect(() => { api<Source[]>('/sources').then(setSources).catch(() => setSources([])); }, []);

  return (
    <main className="min-h-screen bg-[#0a0a0c] text-white pt-28 md:pt-24">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pb-16">
        <h1 className="text-3xl font-bold mb-2">Sources</h1>
        <p className="text-gray-400 mb-8">Sites we read from. The same comic on several sites shows up once; pick the site on the comic page.</p>
        <ul className="grid gap-3">
          {(sources || []).map(s => {
            const [color, label] = HEALTH[s.health] || HEALTH.UNKNOWN;
            return (
              <li key={s.key}>
                <Link href={`/?source=${s.key}`} className="flex items-center gap-4 bg-white/5 border border-white/10 hover:border-emerald-500/40 rounded-2xl p-5">
                  <div className="flex-1">
                    <p className="text-lg font-bold">{s.name}</p>
                    <p className="text-sm text-gray-400">{s.comics.toLocaleString()} comics{s.lastOkAt && ` · checked ${timeAgo(s.lastOkAt)}`}</p>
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
