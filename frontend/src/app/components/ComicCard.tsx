import Link from 'next/link';
import { img, timeAgo, type ComicCard as Comic } from '../lib/api';
import Flag from './Flag';

/** Cover card used by the library, bookmarks and similar grids. */
export default function ComicCard({ comic, badge, footer }: { comic: Comic; badge?: React.ReactNode; footer?: React.ReactNode }) {
  const languages = [...new Set(comic.sources.map(s => s.language))];
  return (
    <Link href={`/comic/${comic.id}`} className="group flex flex-col gap-2">
      <div className="relative aspect-[2/3] w-full rounded-md overflow-hidden bg-line">
        {comic.coverUrl && (
          <img src={img(comic.coverUrl)} alt="" loading="lazy" className={`object-cover w-full h-full transition-transform duration-300 ${comic.adult ? 'nsfw' : 'group-hover:scale-[1.03]'}`} />
        )}
        {languages.length > 0 && (
          <span className="absolute top-1.5 left-1.5 flex gap-1 rounded bg-black/55 p-1" title={comic.sources.map(s => s.name).join(', ')}>
            {languages.map(l => <Flag key={l} code={l} />)}
          </span>
        )}
        {comic.adult && <span className="nsfw-label absolute inset-0 grid place-items-center text-white text-sm font-bold drop-shadow">18+</span>}
        {badge}
      </div>
      <div>
        <h3 className="font-semibold text-sm leading-snug line-clamp-2 text-ink group-hover:text-accent">{comic.title}</h3>
        {footer ?? (
          <p className="text-xs text-muted mt-1 flex justify-between gap-2">
            <span>{comic.latestChapter != null ? `Ch. ${comic.latestChapter}` : ''}</span>
            <span>{timeAgo(comic.lastChapterAt)}</span>
          </p>
        )}
      </div>
    </Link>
  );
}
