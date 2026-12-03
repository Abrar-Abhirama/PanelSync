import Link from 'next/link';
import { img, timeAgo, type ComicCard as Comic } from '../lib/api';

/** Cover card used by the library, bookmarks and similar grids. */
export default function ComicCard({ comic, badge, footer }: { comic: Comic; badge?: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <Link href={`/comic/${comic.id}`} className="group flex flex-col gap-2">
      <div className="relative aspect-[2/3] w-full rounded-xl overflow-hidden ring-1 ring-white/10 bg-white/5 transition-all duration-300 group-hover:ring-emerald-500/50 group-hover:-translate-y-1">
        {comic.coverUrl && (
          <img src={img(comic.coverUrl)} alt="" loading="lazy" className="object-cover w-full h-full transition-transform duration-500 group-hover:scale-105" />
        )}
        <div className="absolute top-2 left-2 flex flex-wrap gap-1">
          {comic.sources.map(s => (
            <span key={s.key} className="bg-black/70 backdrop-blur px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide text-gray-200">
              {s.name.split(' ')[0]}
            </span>
          ))}
        </div>
        {comic.rating != null && (
          <span className="absolute top-2 right-2 bg-black/70 backdrop-blur px-1.5 py-0.5 rounded text-[10px] font-bold text-yellow-400">
            ★ {comic.rating.toFixed(1)}
          </span>
        )}
        {badge}
      </div>
      <div className="px-0.5">
        <h3 className="font-bold text-sm leading-tight line-clamp-2 text-gray-100 group-hover:text-emerald-400 transition-colors">{comic.title}</h3>
        {footer ?? (
          <p className="text-xs text-gray-400 mt-1 flex justify-between gap-2">
            <span>{comic.latestChapter != null ? `Ch. ${comic.latestChapter}` : ''}</span>
            <span className="text-gray-500">{timeAgo(comic.lastChapterAt)}</span>
          </p>
        )}
      </div>
    </Link>
  );
}
