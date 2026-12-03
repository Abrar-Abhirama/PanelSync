'use client';

import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';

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
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    }
  };

  const input = 'w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-4 py-2.5 text-white focus:outline-none focus:border-emerald-500';

  return (
    <main className="min-h-screen bg-[#0a0a0c] text-white pt-28 md:pt-24">
      <div className="max-w-md mx-auto px-4">
        <h1 className="text-3xl font-bold mb-6">Account</h1>
        {!isLoading && !user ? (
          <button onClick={openLoginModal} className="bg-emerald-600 px-6 py-3 rounded-xl font-bold">Log in</button>
        ) : user && (
          <>
            <p className="text-gray-400 mb-8">Signed in as <span className="text-white font-bold">{user.username}</span></p>
            <form onSubmit={submit} className="flex flex-col gap-4 bg-white/5 border border-white/10 rounded-2xl p-6">
              <h2 className="font-bold">Change password</h2>
              {msg && <p role="status" className={msg.ok ? 'text-emerald-400 text-sm' : 'text-red-400 text-sm'}>{msg.text}</p>}
              <label className="text-xs font-bold text-gray-400 uppercase">Current password
                <input type="password" required autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} className={input} />
              </label>
              <label className="text-xs font-bold text-gray-400 uppercase">New password (min 8)
                <input type="password" required minLength={8} autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} className={input} />
              </label>
              <button className="bg-emerald-600 hover:bg-emerald-500 py-3 rounded-xl font-bold">Save</button>
            </form>
            <button onClick={logout} className="mt-6 text-red-400 hover:text-red-300 text-sm">Log out</button>
          </>
        )}
      </div>
    </main>
  );
}
