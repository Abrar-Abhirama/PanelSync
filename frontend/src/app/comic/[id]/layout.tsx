import type { Metadata } from 'next';
import { serverApi } from '../../lib/server';

type Comic = { title: string; description: string | null; coverUrl: string | null; altTitles: string[] };

// Server-rendered title/description/preview image so links shared and search engines see the comic.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const comic = await serverApi<Comic>(`/comics/${encodeURIComponent(id)}`);
  if (!comic) return { title: 'Comic not found · Comicly' };
  const description = comic.description?.slice(0, 200) || `Read ${comic.title} on Comicly.`;
  const image = comic.coverUrl ? `/api/proxy?url=${encodeURIComponent(comic.coverUrl)}` : undefined;
  return {
    title: `${comic.title} · Comicly`,
    description,
    keywords: [comic.title, ...comic.altTitles],
    openGraph: { title: comic.title, description, images: image ? [image] : undefined },
  };
}

export default function ComicLayout({ children }: { children: React.ReactNode }) {
  return children;
}
