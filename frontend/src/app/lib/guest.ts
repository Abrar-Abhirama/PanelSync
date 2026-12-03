// Reading progress for visitors without an account, kept in localStorage and imported on login.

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

export function saveGuestProgress(e: GuestEntry) {
  const rest = guestProgress().filter(x => x.comicId !== e.comicId);
  localStorage.setItem(KEY, JSON.stringify([e, ...rest].slice(0, MAX_COMICS)));
  const read = load<Record<string, number[]>>(READ_KEY, {});
  read[e.comicId] = [...new Set([...(read[e.comicId] || []), e.chapterNumber])];
  localStorage.setItem(READ_KEY, JSON.stringify(read));
}

export const guestReadNumbers = (comicId: number): number[] => load<Record<string, number[]>>(READ_KEY, {})[comicId] || [];

export function clearGuest() {
  localStorage.removeItem(KEY);
  localStorage.removeItem(READ_KEY);
}
