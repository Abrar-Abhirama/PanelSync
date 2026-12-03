'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../contexts/AuthContext';
import { api, timeAgo, errorMessage } from '../lib/api';

type Run = { id: number; kind: string; status: string; startedAt: string; finishedAt: string | null; itemsSeen: number; itemsNew: number; errorType: string | null; error: string | null };
type Source = { id: number; key: string; name: string; enabled: boolean; priority: number; health: string; lastOkAt: string | null; lastError: string | null; blockedUntil: string | null; syncRequestedAt: string | null; comics: number; pending: number; runs: Run[] };
type User = { id: number; username: string; role: string; createdAt: string };
type Report = {
  id: number; reason: string; createdAt: string; user: { username: string } | null;
  chapter: { id: number; number: number; sourceComic: { comicId: number; title: string; source: { name: string } } };
};
type ComicRow = { id: number; title: string; sources: { id: number; title: string; source: SourceRefName }[] };
type SourceRefName = { key: string; name: string };
type Call = <T>(path: string, method?: string, body?: unknown) => Promise<T>;
type Act = (fn: () => Promise<unknown>, ok?: string) => void;

const HEALTH: Record<string, string> = { OK: 'text-emerald-400', BLOCKED: 'text-amber-400', BROKEN: 'text-red-400', UNKNOWN: 'text-gray-400' };
const card = 'bg-white/5 border border-white/10 rounded-2xl p-5';
const btn = 'px-3 py-1.5 rounded-lg text-sm font-semibold border border-white/10 bg-white/5 hover:bg-white/10 disabled:opacity-40';
const input = 'bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500';

export default function AdminDashboard() {
  const { user, token, isLoading } = useAuth();
  const router = useRouter();
  const [stats, setStats] = useState<Record<string, number> | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [msg, setMsg] = useState('');

  const call = useCallback(<T,>(path: string, method = 'GET', body?: unknown) => api<T>(`/admin${path}`, { method, body, token }), [token]);
  const refresh = useCallback(() => {
    call<Record<string, number>>('/stats').then(setStats).catch(() => {});
    call<Source[]>('/sources').then(setSources).catch(() => {});
    call<Report[]>('/reports').then(setReports).catch(() => {});
    call<User[]>('/users').then(setUsers).catch(() => {});
  }, [call]);

  useEffect(() => {
    if (isLoading) return;
    if (user?.role !== 'ADMIN') return router.push('/');
    refresh();
    const t = setInterval(() => call<Source[]>('/sources').then(setSources).catch(() => {}), 10_000);
    return () => clearInterval(t);
  }, [user, isLoading, router, refresh, call]);

  const act: Act = async (fn, ok) => {
    try {
      const r = (await fn()) as { message?: string } | undefined;
      setMsg(ok || r?.message || 'Done');
      refresh();
    } catch (e) {
      setMsg(errorMessage(e));
    }
  };

  if (isLoading || user?.role !== 'ADMIN') return <main className="min-h-screen" />;

  return (
    <main className="min-h-screen bg-[#0a0a0c] text-white pt-28 md:pt-24">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pb-20 flex flex-col gap-8">
        <div className="flex items-end justify-between">
          <h1 className="text-3xl font-black">Admin</h1>
          {msg && <p role="status" className="text-sm text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-1.5">{msg}</p>}
        </div>

        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {Object.entries(stats).map(([k, v]) => (
              <div key={k} className={card}><p className="text-xs uppercase text-gray-400">{k.replace(/([A-Z])/g, ' $1')}</p><p className="text-2xl font-black">{v.toLocaleString()}</p></div>
            ))}
          </div>
        )}

        <section>
          <h2 className="text-xl font-bold mb-1">Sources</h2>
          <p className="text-sm text-gray-400 mb-4">The worker (<code>npm run worker</code>) checks each source every 30 min and crawls everything daily. “Sync now” queues a run within a minute.</p>
          <div className="grid gap-4">
            {sources.map(s => (
              <div key={s.key} className={card}>
                <div className="flex flex-wrap items-center gap-3 mb-3">
                  <h3 className="text-lg font-bold">{s.name}</h3>
                  <span className={`text-sm font-bold ${HEALTH[s.health] || ''}`}>{s.health}</span>
                  {!s.enabled && <span className="text-xs bg-white/10 px-2 py-0.5 rounded">disabled</span>}
                  <span className="text-sm text-gray-400">{s.comics} comics · {s.pending} waiting for details · last OK {timeAgo(s.lastOkAt) || 'never'}</span>
                  <div className="ml-auto flex gap-2">
                    <button className={btn} disabled={!s.enabled || !!s.syncRequestedAt} onClick={() => act(() => call(`/sources/${s.key}/sync`, 'POST'))}>
                      {s.syncRequestedAt ? 'Queued…' : 'Sync now'}
                    </button>
                    {s.blockedUntil && <button className={btn} onClick={() => act(() => call(`/sources/${s.key}`, 'PATCH', { unblock: true }), 'Cooldown cleared')}>Clear cooldown</button>}
                    <button className={btn} onClick={() => act(() => call(`/sources/${s.key}`, 'PATCH', { enabled: !s.enabled }), s.enabled ? 'Disabled' : 'Enabled')}>
                      {s.enabled ? 'Disable' : 'Enable'}
                    </button>
                  </div>
                </div>
                {s.lastError && s.health !== 'OK' && <p className="text-xs text-red-300 bg-red-500/10 rounded-lg p-2 mb-3 break-all">{s.lastError}</p>}
                {s.blockedUntil && new Date(s.blockedUntil) > new Date() && <p className="text-xs text-amber-300 mb-3">Paused until {new Date(s.blockedUntil).toLocaleTimeString()} after the site blocked us.</p>}
                {s.runs.length > 0 && (
                  <table className="w-full text-xs text-left">
                    <thead className="text-gray-500"><tr><th className="py-1">Run</th><th>Status</th><th>Started</th><th>Seen</th><th>New</th><th>Error</th></tr></thead>
                    <tbody>
                      {s.runs.map(r => (
                        <tr key={r.id} className="border-t border-white/5">
                          <td className="py-1">{r.kind}</td>
                          <td className={r.status === 'OK' ? 'text-emerald-400' : r.status === 'FAILED' ? 'text-red-400' : 'text-gray-300'}>{r.status}</td>
                          <td>{timeAgo(r.startedAt)}</td>
                          <td>{r.itemsSeen}</td>
                          <td>{r.itemsNew}</td>
                          <td className="text-red-300 truncate max-w-[280px]" title={r.error || ''}>{r.errorType}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="text-xl font-bold mb-4">Reports {reports.length > 0 && <span className="text-amber-400">({reports.length})</span>}</h2>
          {reports.length ? (
            <ul className="grid gap-2">
              {reports.map(r => (
                <li key={r.id} className={`${card} !p-3 flex flex-wrap items-center gap-3`}>
                  <Link href={`/comic/${r.chapter.sourceComic.comicId}/chapter/${r.chapter.id}`} className="font-semibold hover:text-emerald-400">
                    {r.chapter.sourceComic.title} · Ch. {r.chapter.number}
                  </Link>
                  <span className="text-xs text-gray-400">{r.chapter.sourceComic.source.name} · {r.user?.username || 'guest'} · {timeAgo(r.createdAt)}</span>
                  <span className="text-sm text-gray-200 w-full sm:w-auto sm:flex-1">{r.reason}</span>
                  <button className={btn} onClick={() => act(() => call(`/reports/${r.id}/resolve`, 'POST'), 'Resolved')}>Resolve</button>
                </li>
              ))}
            </ul>
          ) : <p className="text-gray-500 text-sm">No open reports.</p>}
        </section>

        <MergeTool call={call} onDone={m => { setMsg(m); refresh(); }} />

        <UsersPanel users={users} me={user.id} call={call} act={act} />
      </div>
    </main>
  );
}

/** Fix wrong cross-source matching: merge two comics, or split a source out of a comic. */
function MergeTool({ call, onDone }: { call: Call; onDone: (m: string) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<ComicRow[]>([]);
  const [from, setFrom] = useState<number | null>(null);

  const search = useCallback(() => {
    if (q.trim().length < 2) return setResults([]);
    call<ComicRow[]>(`/comics?q=${encodeURIComponent(q)}`).then(setResults).catch(() => {});
  }, [q, call]);

  useEffect(() => {
    const t = setTimeout(search, 300);
    return () => clearTimeout(t);
  }, [search]);

  const run = (p: Promise<unknown>, m: string) => p.then(() => { onDone(m); setFrom(null); search(); }).catch(e => onDone(errorMessage(e)));

  return (
    <section>
      <h2 className="text-xl font-bold mb-1">Merge / split comics</h2>
      <p className="text-sm text-gray-400 mb-4">Same comic shown twice? Pick it, then “merge into” the one to keep. Wrongly joined? Split its source out.</p>
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search comics by title…" className={`${input} w-full max-w-md mb-3`} />
      <ul className="grid gap-2">
        {results.map(c => (
          <li key={c.id} className={`${card} !p-3 flex flex-wrap items-center gap-3 ${from === c.id ? 'ring-2 ring-emerald-500' : ''}`}>
            <span className="text-gray-500 text-xs">#{c.id}</span>
            <span className="font-semibold">{c.title}</span>
            {c.sources.map(s => (
              <span key={s.id} className="text-xs bg-white/10 rounded px-2 py-0.5 flex items-center gap-1">
                {s.source.name}
                {c.sources.length > 1 && <button className="text-red-300 hover:text-red-200" title="Split this source into its own comic"
                  onClick={() => run(call(`/source-comics/${s.id}/split`, 'POST'), `Split ${s.source.name} out`)}>✂</button>}
              </span>
            ))}
            <div className="ml-auto flex gap-2">
              {from === null && <button className={btn} onClick={() => setFrom(c.id)}>Select</button>}
              {from === c.id && <button className={btn} onClick={() => setFrom(null)}>Cancel</button>}
              {from !== null && from !== c.id && (
                <button className={`${btn} !bg-emerald-600 !border-emerald-500`} onClick={() => run(call(`/comics/${from}/merge`, 'POST', { intoId: c.id }), `Merged #${from} into #${c.id}`)}>
                  Merge #{from} into this
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function UsersPanel({ users, me, call, act }: { users: User[]; me: number; call: Call; act: Act }) {
  const [form, setForm] = useState({ username: '', password: '', role: 'USER' });

  return (
    <section>
      <h2 className="text-xl font-bold mb-4">Users ({users.length})</h2>
      <form className="flex flex-wrap gap-2 mb-4" onSubmit={e => { e.preventDefault(); act(() => call('/users', 'POST', form), 'User created'); setForm({ username: '', password: '', role: 'USER' }); }}>
        <input required placeholder="username" value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} className={input} />
        <input required type="password" minLength={8} placeholder="password (min 8)" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} className={input} />
        <select value={form.role} onChange={e => setForm({ ...form, role: e.target.value })} className={input}><option>USER</option><option>ADMIN</option></select>
        <button className={`${btn} !bg-emerald-600 !border-emerald-500`}>Add user</button>
      </form>
      <table className="w-full text-sm text-left">
        <thead className="text-gray-500"><tr><th className="py-2">User</th><th>Role</th><th>Joined</th><th /></tr></thead>
        <tbody>
          {users.map(u => (
            <tr key={u.id} className="border-t border-white/5">
              <td className="py-2 font-semibold">{u.username}{u.id === me && <span className="text-gray-500"> (you)</span>}</td>
              <td>
                <select disabled={u.id === me} value={u.role} className={input} onChange={e => act(() => call(`/users/${u.id}`, 'PUT', { role: e.target.value }), 'Role updated')}>
                  <option>USER</option><option>ADMIN</option>
                </select>
              </td>
              <td className="text-gray-400">{new Date(u.createdAt).toLocaleDateString()}</td>
              <td className="text-right flex gap-2 justify-end py-2">
                <button className={btn} onClick={() => { const p = prompt(`New password for ${u.username} (min 8)`); if (p) act(() => call(`/users/${u.id}`, 'PUT', { password: p }), 'Password reset'); }}>Reset password</button>
                {u.id !== me && <button className={`${btn} text-red-400`} onClick={() => { if (confirm(`Delete ${u.username}?`)) act(() => call(`/users/${u.id}`, 'DELETE'), 'User deleted'); }}>Delete</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
