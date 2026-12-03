'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';

import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';

export default function Header() {
  const [isVisible, setIsVisible] = useState(true);
  const [lastScrollY, setLastScrollY] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const { user, token, logout, openLoginModal } = useAuth();
  const [newCount, setNewCount] = useState(0);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isChapterPage = pathname.includes('/chapter/');
  const [dynamicGenres, setDynamicGenres] = useState<string[]>([]);

  const currentGenres = searchParams.get('genre') ? searchParams.get('genre')!.split(',') : [];

  const toggleGenre = (genre: string) => {
    const newGenres = currentGenres.includes(genre)
      ? currentGenres.filter(g => g !== genre)
      : [...currentGenres, genre];
    
    const params = new URLSearchParams(searchParams.toString());
    if (newGenres.length > 0) {
      params.set('genre', newGenres.join(','));
    } else {
      params.delete('genre');
    }
    params.set('page', '1');
    router.push(`/?${params.toString()}`);
  };

  // Fetch unique genres from backend
  useEffect(() => {
    fetch('/api/comics/genres')
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) setDynamicGenres(data);
      })
      .catch(console.error);
  }, []);

  // In-app notification: bookmarked comics with unread chapters. Re-checked on every navigation.
  useEffect(() => {
    if (!token) return;
    api<{ count: number }>('/bookmarks/new-count', { token }).then(r => setNewCount(r.count)).catch(() => {});
  }, [token, pathname]);
  const badge = token && newCount > 0 && (
    <span className="ml-1.5 bg-emerald-500 text-black text-[10px] font-black rounded-full px-1.5 py-0.5" aria-label={`${newCount} with new chapters`}>{newCount}</span>
  );

  // Instant Live Search with Debounce
  useEffect(() => {
    if (!isTyping) return;
    
    const timer = setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString());
      if (searchQuery.trim()) {
        params.set('q', searchQuery.trim());
      } else {
        params.delete('q');
      }
      params.set('page', '1');
      router.push(`/?${params.toString()}`);
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery, isTyping, router, searchParams]);

  useEffect(() => {
    const controlNavbar = () => {
      if (typeof window !== 'undefined') {
        if (window.scrollY > lastScrollY && window.scrollY > 50) {
          setIsVisible(false);
          setIsFilterOpen(false);
          setIsMobileMenuOpen(false);
        } else {
          setIsVisible(true);
        }
        setLastScrollY(window.scrollY);
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('scroll', controlNavbar);
      return () => window.removeEventListener('scroll', controlNavbar);
    }
  }, [lastScrollY]);

  if (isChapterPage) return null; // the reader draws its own bars

  return (
    <header 
      className={`fixed top-0 left-0 w-full z-[100] bg-[#0a0a0c]/80 backdrop-blur-xl border-b border-white/5 transition-transform duration-300 ${
        isVisible ? 'translate-y-0' : '-translate-y-full'
      }`}
    >
      <div className={`max-w-7xl mx-auto px-4 md:px-6 py-3 md:py-4 flex flex-col md:flex-row items-center justify-between gap-3 md:gap-0`}>
        
        {/* Top Row on Mobile: Logo & Hamburger */}
        <div className={`flex items-center justify-between w-full md:w-auto`}>
          <Link href="/" className="text-2xl font-black tracking-tighter text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-green-500 to-teal-500">
            Comicly.
          </Link>
          
          <button 
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)} 
              className="md:hidden text-gray-300 hover:text-white p-1"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                {isMobileMenuOpen ? (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                )}
              </svg>
            </button>
        </div>
        
        <>
            {/* Middle: Search & Filter (Visible on both) */}
            <div className="flex items-center gap-2 w-full md:w-auto order-3 md:order-2">
              <div className="relative shrink-0">
                <button 
                  type="button"
                  onClick={() => setIsFilterOpen(!isFilterOpen)}
                  className="cursor-pointer bg-white/5 border border-white/10 hover:border-emerald-500/50 hover:text-emerald-400 text-gray-300 rounded-full px-3 md:px-4 py-2 text-sm font-bold transition-all flex items-center gap-2 h-10"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" /></svg>
                  <span className="hidden sm:inline">Filter</span>
                </button>
                
                {isFilterOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setIsFilterOpen(false)}></div>
                    <div className="absolute top-full left-0 md:left-auto md:right-0 mt-2 w-48 bg-[#0a0a0c]/95 backdrop-blur-xl border border-white/10 rounded-xl shadow-2xl py-2 z-50 max-h-80 overflow-y-auto [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-emerald-500/50 [&::-webkit-scrollbar-track]:bg-transparent">
                      <div className="px-4 py-2 text-xs font-bold text-gray-500 uppercase tracking-wider border-b border-white/5 mb-1 sticky top-0 bg-[#0a0a0c]/95 backdrop-blur-xl">
                        Genres {dynamicGenres.length > 0 && `(${dynamicGenres.length})`}
                      </div>
                      {dynamicGenres.length === 0 && (
                         <div className="px-4 py-2 text-xs text-gray-500 italic">Loading...</div>
                      )}
                      {dynamicGenres.map(genre => {
                        const isSelected = currentGenres.includes(genre);
                        return (
                          <button
                            key={genre}
                            onClick={() => toggleGenre(genre)}
                            className={`w-full text-left px-4 py-2 text-sm transition-colors flex items-center justify-between ${
                              isSelected ? 'bg-emerald-500/20 text-emerald-400' : 'text-gray-300 hover:bg-white/5'
                            }`}
                          >
                            <span>{genre}</span>
                            {isSelected && <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" /></svg>}
                          </button>
                        );
                      })}
                      <div className="border-t border-white/5 mt-1 pt-1">
                        <button
                          onClick={() => {
                            setIsFilterOpen(false);
                            router.push(`/`);
                          }}
                          className="w-full text-left px-4 py-2 text-sm text-gray-500 hover:text-white transition-colors"
                        >
                          Clear Filter
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>

              <form onSubmit={(e) => e.preventDefault()} className="relative flex-1">
                <input 
                  type="text" 
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setIsTyping(true);
                  }}
                  placeholder="Search comics..." 
                  className="w-full md:w-64 bg-white/5 border border-white/10 rounded-full h-10 pl-4 pr-10 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500/50 focus:bg-white/10 transition-all"
                />
                <button type="button" className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                </button>
              </form>
            </div>

            {/* Desktop Nav */}
            <nav className="hidden md:flex items-center space-x-6 order-2 md:order-3">
              <Link href="/" className="text-gray-300 hover:text-emerald-400 font-medium transition-colors">Library</Link>
              <Link href="/sources" className="text-gray-300 hover:text-emerald-400 font-medium transition-colors">Sources</Link>
              {user && (
                <>
                  <Link href={newCount ? '/bookmarks?new=1' : '/bookmarks'} className="text-gray-300 hover:text-emerald-400 font-medium transition-colors">Bookmarks{badge}</Link>
                  <Link href="/history" className="text-gray-300 hover:text-emerald-400 font-medium transition-colors">History</Link>
                  {user.role === 'ADMIN' && (
                    <Link href="/admin" className="text-emerald-500 hover:text-emerald-400 font-bold transition-colors">Admin Panel</Link>
                  )}
                  <div className="flex items-center gap-4 ml-4 pl-4 border-l border-white/10">
                    <Link href="/account" className="text-white font-bold hover:text-emerald-400">{user.username}</Link>
                    <button onClick={logout} className="cursor-pointer text-gray-500 hover:text-red-400 transition-colors text-xs uppercase tracking-wider font-bold">Logout</button>
                  </div>
                </>
              )}
              {!user && (
                <>
                  <Link href="/history" className="text-gray-300 hover:text-emerald-400 font-medium transition-colors">History</Link>
                  <button onClick={openLoginModal} className="text-gray-300 hover:text-emerald-400 transition-colors font-medium">Bookmarks</button>
                  <button onClick={openLoginModal} className="bg-emerald-600/20 text-emerald-400 hover:bg-emerald-500 hover:text-white px-4 py-1.5 rounded-full transition-colors border border-emerald-500/30 font-bold ml-4">Login</button>
                </>
              )}
            </nav>
        </>
      </div>

      {/* Mobile Menu Dropdown */}
      {isMobileMenuOpen && (
        <div className="md:hidden bg-[#0a0a0c]/95 backdrop-blur-xl border-t border-white/5 py-4 px-4 flex flex-col gap-4 shadow-xl absolute w-full left-0 top-full">
          <Link href="/" onClick={() => setIsMobileMenuOpen(false)} className="text-gray-300 font-medium hover:text-emerald-400">Library</Link>
          <Link href="/sources" onClick={() => setIsMobileMenuOpen(false)} className="text-gray-300 font-medium hover:text-emerald-400">Sources</Link>
          
          {user ? (
            <>
              <Link href={newCount ? '/bookmarks?new=1' : '/bookmarks'} onClick={() => setIsMobileMenuOpen(false)} className="text-gray-300 font-medium hover:text-emerald-400">Bookmarks{badge}</Link>
              <Link href="/history" onClick={() => setIsMobileMenuOpen(false)} className="text-gray-300 font-medium hover:text-emerald-400">History</Link>
              {user.role === 'ADMIN' && (
                <Link href="/admin" onClick={() => setIsMobileMenuOpen(false)} className="text-emerald-500 font-bold hover:text-emerald-400">Admin Panel</Link>
              )}
              <div className="border-t border-white/5 pt-4 mt-2 flex items-center justify-between">
                <Link href="/account" onClick={() => setIsMobileMenuOpen(false)} className="text-white font-bold">{user.username}</Link>
                <button onClick={() => { logout(); setIsMobileMenuOpen(false); }} className="cursor-pointer text-red-400 font-bold text-sm uppercase tracking-wider">Logout</button>
              </div>
            </>
          ) : (
            <>
              <Link href="/history" onClick={() => setIsMobileMenuOpen(false)} className="text-gray-300 font-medium hover:text-emerald-400">History</Link>
              <button onClick={() => { openLoginModal(); setIsMobileMenuOpen(false); }} className="text-left text-gray-300 font-medium hover:text-emerald-400">Bookmarks</button>
              <div className="border-t border-white/5 pt-4 mt-2">
                <button onClick={() => { openLoginModal(); setIsMobileMenuOpen(false); }} className="w-full bg-emerald-600/20 text-emerald-400 hover:bg-emerald-500 hover:text-white px-4 py-2 rounded-full transition-colors border border-emerald-500/30 font-bold text-center">
                  Login
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </header>
  );
}
