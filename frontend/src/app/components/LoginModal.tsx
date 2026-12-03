'use client';

import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { api, errorMessage } from '../lib/api';

export default function LoginModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await api<{ token: string; user: { id: number; username: string; role: string } }>(`/auth/${mode}`, { method: 'POST', body: { username, password } });
      await login(data.token, data.user);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const input = 'w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-4 py-2.5 text-white focus:outline-none focus:border-emerald-500 focus:bg-white/10 transition-colors';

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/60 backdrop-blur-md" onClick={onClose}>
      <div className="bg-[#0a0a0c] border border-white/10 p-8 rounded-2xl w-full max-w-sm shadow-2xl relative" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="login-title">
        <button onClick={onClose} aria-label="Close" className="absolute top-4 right-4 text-gray-400 hover:text-white transition-colors">
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
        </button>

        <h2 id="login-title" className="text-xl font-black text-white mb-2 text-center">
          {mode === 'login' ? 'Welcome back' : 'Create an account'}
        </h2>
        <p className="text-gray-400 text-sm text-center mb-6">Sync bookmarks and reading progress across devices.</p>

        {error && <div className="bg-red-500/10 border border-red-500/50 text-red-400 p-3 rounded-lg text-sm mb-4" role="alert">{error}</div>}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
            Username
            <input type="text" required autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} className={input} />
          </label>
          <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
            Password
            <input type="password" required minLength={mode === 'register' ? 8 : undefined}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password} onChange={e => setPassword(e.target.value)} className={input} />
          </label>
          <button type="submit" disabled={loading} className="w-full mt-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-3 rounded-xl transition-all disabled:opacity-50">
            {loading ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Sign up'}
          </button>
        </form>

        <button
          onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}
          className="w-full mt-4 text-sm text-gray-400 hover:text-emerald-400 transition-colors"
        >
          {mode === 'login' ? 'No account yet? Sign up' : 'Already have an account? Log in'}
        </button>
      </div>
    </div>
  );
}
