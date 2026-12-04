'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { api, errorMessage, type SourceRef } from '../lib/api';
import Flag from '../components/Flag';
import { getSourceOrder, setSourceOrder } from '../lib/prefs';

/** Favourite sources, top = opened by default. Works for guests too (saved in the browser). */
function SourceOrder({ token }: { token: string | null }) {
  const [order, setOrder] = useState<SourceRef[]>([]);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    Promise.all([api<SourceRef[]>('/sources'), getSourceOrder(token)]).then(([sources, keys]) => {
      const rank = (k: string) => (keys.includes(k) ? keys.indexOf(k) : 99);
      setOrder([...sources].sort((a, b) => rank(a.key) - rank(b.key)));
    }).catch(() => {});
  }, [token]);

  const move = async (i: number, d: -1 | 1) => {
    const next = [...order];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setOrder(next);
    await setSourceOrder(next.map(s => s.key), token);
    setSaved(true);
  };

  return (
    <section className="bg-surface border border-line rounded-lg p-6 mb-6">
      <h2 className="font-bold mb-1">Preferred sources</h2>
      <p className="text-sm text-muted mb-4">The top source opens by default when a comic is on several sites.{saved && <span className="text-accent"> Saved.</span>}</p>
      <ol className="flex flex-col gap-2">
        {order.map((s, i) => (
          <li key={s.key} className="flex items-center gap-3 bg-paper border border-line rounded-md px-3 py-2">
            <span className="text-muted w-4">{i + 1}</span>
            <span className="flex-1 flex items-center gap-2"><Flag code={s.language} />{s.name}</span>
            <button onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${s.name} up`} className="px-2 disabled:opacity-30">↑</button>
            <button onClick={() => move(i, 1)} disabled={i === order.length - 1} aria-label={`Move ${s.name} down`} className="px-2 disabled:opacity-30">↓</button>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function AccountPage() {
  const { user, token, isLoading, openLoginModal, logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/auth/password', { method: 'PUT', body: { currentPassword: current, newPassword: next }, token });
      setMsg({ ok: true, text: 'Password changed.' });
      setCurrent(''); setNext('');
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err) });
    }
  };

  const input = 'w-full mt-1 bg-surface border border-line rounded-lg px-4 py-2.5 text-ink focus:outline-none focus:border-accent';

  return (
    <main className="min-h-screen bg-paper text-ink pt-8">
      <div className="max-w-md mx-auto px-4">
        <h1 className="text-3xl font-bold mb-6">Settings</h1>
        {!isLoading && <SourceOrder token={token} />}
        {!isLoading && !user ? (
          <button onClick={openLoginModal} className="bg-accent px-6 py-3 rounded-md font-bold text-white">Log in to sync progress</button>
        ) : user && (
          <>
            <p className="text-muted mb-8">Signed in as <span className="text-ink font-bold">{user.username}</span></p>
            <form onSubmit={submit} className="flex flex-col gap-4 bg-surface border border-line rounded-lg p-6">
              <h2 className="font-bold">Change password</h2>
              {msg && <p role="status" className={msg.ok ? 'text-accent text-sm' : 'text-red-700 dark:text-red-400 text-sm'}>{msg.text}</p>}
              <label className="text-xs font-bold text-muted">Current password
                <input type="password" required autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} className={input} />
              </label>
              <label className="text-xs font-bold text-muted">New password (min 8)
                <input type="password" required minLength={8} autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} className={input} />
              </label>
              <button className="bg-accent hover:bg-accent-strong py-3 rounded-md font-bold text-white">Save</button>
            </form>
            <button onClick={logout} className="mt-6 text-red-700 dark:text-red-400 hover:text-red-700 dark:hover:text-red-400 text-sm">Log out</button>
          </>
        )}
      </div>
    </main>
  );
}
