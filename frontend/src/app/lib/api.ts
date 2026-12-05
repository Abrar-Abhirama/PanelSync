// One place for talking to the backend (/api is proxied to Express, see next.config.ts).

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; token?: string | null } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`/api${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status})`);
  return data as T;
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Images always go through our proxy (adds the Referer the source CDN wants). */
export const img = (url?: string | null) => (url ? `/api/proxy?url=${encodeURIComponent(url)}` : '');

export function timeAgo(date?: string | null) {
  if (!date) return '';
  const s = (Date.now() - new Date(date).getTime()) / 1000;
  if (s < 60) return 'just now';
  const units: [number, string][] = [[31536000, 'y'], [2592000, 'mo'], [604800, 'w'], [86400, 'd'], [3600, 'h'], [60, 'm']];
  for (const [secs, label] of units) if (s >= secs) return `${Math.floor(s / secs)}${label} ago`;
  return '';
}

export const chapterLabel = (c: { number: number; title?: string | null }) => c.title || `Chapter ${c.number}`;

export type SourceRef = { key: string; name: string; language: string };

const LANGUAGES: Record<string, string> = { en: 'English', id: 'Indonesian' };
export const languageName = (code: string) => LANGUAGES[code] || code.toUpperCase();
export type RecentRead = {
  chapterId: number; chapterNumber: number; pageNumber: number; updatedAt: string; chapterTitle: string | null;
  comic: { id: number; title: string; coverUrl: string | null; latestChapter: number | null };
};
export type Page<T> = { data: T[]; meta: { total: number; page: number; limit: number; totalPages: number } };
export type ComicCard = {
  id: number;
  title: string;
  coverUrl: string | null;
  rating: number | null;
  status: string | null;
  type: string | null;
  latestChapter: number | null;
  lastChapterAt: string | null;
  adult: boolean;
  sources: SourceRef[];
};
