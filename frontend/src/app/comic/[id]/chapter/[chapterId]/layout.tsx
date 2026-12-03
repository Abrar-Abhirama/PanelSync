import type { Metadata } from 'next';
import { serverApi } from '../../../../lib/server';

type Chapter = { number: number; comic: { title: string } };

export async function generateMetadata({ params }: { params: Promise<{ chapterId: string }> }): Promise<Metadata> {
  const { chapterId } = await params;
  const ch = await serverApi<Chapter>(`/chapters/${encodeURIComponent(chapterId)}?pages=0`);
  return { title: ch ? `${ch.comic.title} Chapter ${ch.number} · Comicly` : 'Comicly', robots: { index: false } };
}

export default function ChapterLayout({ children }: { children: React.ReactNode }) {
  return children;
}
