import Link from 'next/link';
import { img, timeAgo, type ComicCard as Comic } from '../lib/api';

/** Cover card used by the library, bookmarks and similar grids. */
export default function ComicCard({ comic, badge, footer }: { comic: Comic; badge?: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <Link href={`/comic/${comic.id}`} className="group flex flex-col gap-2">
      <div className="relative aspect-[2/3] w-full rounded-md overflow-hidden bg-line">
        {comic.coverUrl && (
          <img src={img(comic.coverUrl)} alt="" loading="lazy" className="object-cover w-full h-full group-hover:opacity-90" />
        )}
        {badge}
      </div>
      <div>
        <h3 className="font-semibold text-sm leading-snug line-clamp-2 text-ink group-hover:text-accent">{comic.title}</h3>
        {footer ?? (
          <p className="text-xs text-muted mt-0.5 flex justify-between gap-2">
            <span>{comic.latestChapter != null ? `Ch. ${comic.latestChapter}` : ''}</span>
            <span>{timeAgo(comic.lastChapterAt)}</span>
          </p>
        )}
        <p className="text-xs text-muted mt-0.5 truncate">{comic.sources.map(s => s.name).join(', ')}</p>
      </div>
    </Link>
  );
}
