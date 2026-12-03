import { api } from './api';

// Source preference: first key = default source when opening a comic.
// Saved on the account when logged in, in localStorage otherwise.
const KEY = 'source_order_v1';

export async function getSourceOrder(token: string | null): Promise<string[]> {
  if (token) {
    const r = await api<{ sourceOrder: string[] }>('/user/settings', { token }).catch(() => null);
    if (r?.sourceOrder.length) return r.sourceOrder;
  }
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return [];
  }
}

export async function setSourceOrder(order: string[], token: string | null) {
  localStorage.setItem(KEY, JSON.stringify(order));
  if (token) await api('/user/settings', { method: 'PUT', body: { sourceOrder: order }, token }).catch(() => {});
}

/** Picking a source on a comic makes it the favourite. */
export async function preferSource(key: string, token: string | null) {
  const order = await getSourceOrder(token);
  await setSourceOrder([key, ...order.filter(k => k !== key)], token);
}
