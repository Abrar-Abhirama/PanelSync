// Reading progress for visitors without an account, kept in localStorage and imported on login.
import { useSyncExternalStore } from 'react';

export type GuestEntry = {
  comicId: number;
  chapterId: number;
  chapterNumber: number;
  chapterTitle: string | null;
  pageNumber: number;
  readAt: string;
  comic: { title: string; coverUrl: string | null };
};

const KEY = 'guest_progress_v1';
const READ_KEY = 'guest_read_v1'; // { [comicId]: chapterNumber[] }
const MAX_COMICS = 200;

const load = <T,>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) || '') as T;
  } catch {
    return fallback;
  }
};

export const guestProgress = (): GuestEntry[] => load<GuestEntry[]>(KEY, []);

// React subscription, so components re-render when guest progress changes (also from other tabs).
type GuestState = { progress: GuestEntry[]; read: Record<string, number[]> };
const EMPTY: GuestState = { progress: [], read: {} };
const listeners = new Set<() => void>();
let cache: { raw: string | null; readRaw: string | null; value: GuestState } | null = null;

function snapshot(): GuestState {
  const raw = localStorage.getItem(KEY);
  const readRaw = localStorage.getItem(READ_KEY);
  if (!cache || cache.raw !== raw || cache.readRaw !== readRaw) {
    cache = { raw, readRaw, value: { progress: guestProgress(), read: load<Record<string, number[]>>(READ_KEY, {}) } };
  }
  return cache.value;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  window.addEventListener('storage', fn);
  return () => { listeners.delete(fn); window.removeEventListener('storage', fn); };
}
const notify = () => listeners.forEach(fn => fn());

/** Guest progress as React state; empty during server rendering. */
export const useGuest = () => useSyncExternalStore(subscribe, snapshot, () => EMPTY);

export function saveGuestProgress(e: GuestEntry) {
  const rest = guestProgress().filter(x => x.comicId !== e.comicId);
  localStorage.setItem(KEY, JSON.stringify([e, ...rest].slice(0, MAX_COMICS)));
  const read = load<Record<string, number[]>>(READ_KEY, {});
  read[e.comicId] = [...new Set([...(read[e.comicId] || []), e.chapterNumber])];
  localStorage.setItem(READ_KEY, JSON.stringify(read));
  notify();
}

export function clearGuest() {
  localStorage.removeItem(KEY);
  localStorage.removeItem(READ_KEY);
  notify();
}
