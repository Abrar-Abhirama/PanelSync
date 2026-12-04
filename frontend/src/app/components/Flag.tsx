import { languageName } from '../lib/api';

// SVG, not emoji: Windows renders flag emoji as two letters ("ID", "GB").
const FLAGS: Record<string, { viewBox: string; body: React.ReactNode }> = {
  id: {
    viewBox: '0 0 3 2',
    body: <><rect width="3" height="1" fill="#CE1126" /><rect y="1" width="3" height="1" fill="#fff" /></>,
  },
  en: {
    viewBox: '0 0 60 30',
    body: (
      <>
        <rect width="60" height="30" fill="#012169" />
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6" />
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#C8102E" strokeWidth="2" />
        <path d="M30,0 v30 M0,15 h60" stroke="#fff" strokeWidth="10" />
        <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" strokeWidth="6" />
      </>
    ),
  },
};

/** Flag for a source's language. `decorative` when the language name is already written next to it. */
export default function Flag({ code, decorative = false, className = '' }: { code: string; decorative?: boolean; className?: string }) {
  const flag = FLAGS[code];
  const a11y = decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': languageName(code) };
  if (!flag) {
    return <span {...a11y} title={languageName(code)} className={`inline-grid place-items-center h-3.5 px-1 rounded-sm bg-line text-[9px] font-bold text-muted ${className}`}>{code.toUpperCase()}</span>;
  }
  return (
    <span {...a11y} title={languageName(code)} className={`inline-block shrink-0 h-3.5 w-5 overflow-hidden rounded-[2px] ring-1 ring-black/15 align-[-2px] ${className}`}>
      <svg viewBox={flag.viewBox} preserveAspectRatio="xMidYMid slice" className="block h-full w-full">{flag.body}</svg>
    </span>
  );
}
