'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';

const navLink = (active: boolean) =>
  `whitespace-nowrap text-sm ${active ? 'text-ink font-semibold' : 'text-muted hover:text-ink'}`;

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('theme', next); } catch {}
}

/** Both icons are rendered; CSS shows the right one, so server and client markup match. */
function ThemeToggle() {
  return (
    <button onClick={toggleTheme} aria-label="Switch light/dark mode" title="Switch light/dark mode"
      className="shrink-0 w-9 h-9 grid place-items-center rounded-md text-muted hover:text-ink hover:bg-line/60">
      <svg className="w-5 h-5 dark:hidden" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" /></svg>
      <svg className="w-5 h-5 hidden dark:block" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><circle cx="12" cy="12" r="4" /><path strokeLinecap="round" d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4l1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4l1.4-1.4" /></svg>
    </button>
  );
}

function toggleNsfw() {
  const show = document.documentElement.dataset.nsfw !== 'show';
  if (show) document.documentElement.dataset.nsfw = 'show'; else delete document.documentElement.dataset.nsfw;
  try { localStorage.setItem('nsfw', show ? 'show' : 'hide'); } catch {}
}

/** "18+" switch for blurred covers. State lives on <html>, like the theme, so markup is the same on server and client. */
function NsfwToggle() {
  return (
    <button onClick={toggleNsfw} aria-label="Show or blur 18+ covers" title="Show or blur 18+ covers"
      className="shrink-0 h-9 px-2 rounded-md text-xs font-bold text-muted hover:text-ink hover:bg-line/60 [[data-nsfw=show]_&]:bg-accent-soft [[data-nsfw=show]_&]:text-accent">
      18+
    </button>
  );
}

export default function Header() {
  const { user, token, logout, openLoginModal } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') || '');
  const [newCount, setNewCount] = useState(0);

  // Bookmarked comics with unread chapters. Re-checked on every navigation.
  useEffect(() => {
    if (!token) return;
    api<{ count: number }>('/bookmarks/new-count', { token }).then(r => setNewCount(r.count)).catch(() => {});
  }, [token, pathname]);

  // Live search, debounced. Navigates only from typing: an effect keyed on the URL would re-fire on every
  // later navigation and bounce the user back to the library.
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onSearch = (value: string) => {
    setSearchQuery(value);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      const params = new URLSearchParams(pathname === '/' ? searchParams.toString() : '');
      if (value.trim()) params.set('q', value.trim()); else params.delete('q');
      params.delete('page');
      router.push(`/?${params}`);
    }, 300);
  };
  useEffect(() => () => clearTimeout(searchTimer.current), []);

  if (pathname.includes('/chapter/')) return null; // the reader draws its own bars

  const links: [string, string][] = [['/', 'Library'], ['/sources', 'Sources'], ['/history', 'History']];

  return (
    <header className="sticky top-0 z-50 bg-paper/95 border-b border-line">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 min-h-14 py-2 flex flex-wrap items-center gap-x-4 gap-y-2 sm:gap-x-6">
        <Link href="/" className="text-lg font-bold tracking-tight text-ink shrink-0">Comicly</Link>

        <form role="search" onSubmit={e => e.preventDefault()} className="order-last w-full sm:order-none sm:w-auto sm:flex-1 sm:max-w-sm">
          <input
            type="search"
            value={searchQuery}
            onChange={e => onSearch(e.target.value)}
            placeholder="Search titles"
            aria-label="Search titles"
            className="w-full h-9 rounded-md bg-surface border border-line px-3 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-accent"
          />
        </form>

        <nav className="ml-auto min-w-0 flex items-center gap-4 sm:gap-5 overflow-x-auto">
          {links.map(([href, label]) => (
            <Link key={href} href={href} className={`${navLink(pathname === href)} ${href === '/history' ? 'hidden sm:inline' : ''}`}>{label}</Link>
          ))}
          <NsfwToggle />
          <ThemeToggle />
          {user ? (
            <>
              <Link href={newCount ? '/bookmarks?new=1' : '/bookmarks'} className={navLink(pathname === '/bookmarks')}>
                Bookmarks
                {newCount > 0 && (
                  <span className="ml-1 rounded-full bg-accent text-white text-[11px] font-semibold px-1.5" aria-label={`${newCount} with new chapters`}>{newCount}</span>
                )}
              </Link>
              {user.role === 'ADMIN' && <Link href="/admin" className={navLink(pathname === '/admin')}>Admin</Link>}
              <Link href="/account" className={navLink(pathname === '/account')}>{user.username}</Link>
              <button onClick={logout} className="hidden sm:inline text-sm text-muted hover:text-ink">Log out</button>
            </>
          ) : (
            <button onClick={openLoginModal} className="h-9 px-3 rounded-md bg-accent text-white text-sm font-semibold hover:bg-accent-strong whitespace-nowrap">Log in</button>
          )}
        </nav>
      </div>
    </header>
  );
}
