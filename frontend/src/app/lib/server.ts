// Server-side fetch straight to the Express API (no /api rewrite on the server).
const API_URL = process.env.API_URL || 'http://localhost:5000';

export async function serverApi<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_URL}/api${path}`, { next: { revalidate: 300 } });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null; // metadata is best effort; the page still renders client-side
  }
}
