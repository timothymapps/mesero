// Brand ornament (T1201, moved by T1807). Purely decorative: hidden from assistive technology, never focusable,
// never interactive. Colours are the brand tokens (cobalt tile, terracotta, flag-red hibiscus).

export type HibiscusTone = 'default' | 'inverse';

/**
 * A hibiscus over a hand-painted cobalt tile. Size comes from `className` (e.g. `h-auto w-full`, `h-16 w-16`).
 * `tone="inverse"` is for dark surfaces such as the signed-in sidebar (`bg-ink`): the tile body stays light, and only
 * its cobalt outline becomes the cream canvas colour so the edge still reads against the dark background.
 */
export function HibiscusTile({ className, tone = 'default' }: { className?: string; tone?: HibiscusTone }) {
  const outline = tone === 'inverse' ? 'stroke-canvas' : 'stroke-primary';
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false" className={className}>
      <rect x="14" y="14" width="92" height="92" rx="10" className={`fill-card ${outline}`} strokeWidth="4" />
      <rect x="24" y="24" width="72" height="72" rx="6" className="fill-none stroke-primary" strokeWidth="2" opacity="0.5" />
      <g className="fill-primary" opacity="0.35">
        <circle cx="24" cy="24" r="7" />
        <circle cx="96" cy="24" r="7" />
        <circle cx="24" cy="96" r="7" />
        <circle cx="96" cy="96" r="7" />
      </g>
      <g transform="translate(60 60)">
        {[0, 72, 144, 216, 288].map((angle) => (
          <ellipse key={angle} cx="0" cy="-19" rx="13" ry="21" transform={`rotate(${angle})`} className="fill-marketing" />
        ))}
        <circle r="8" className="fill-marketing-hover" />
        <path d="M0 0 L14 -24" className="stroke-terracotta" strokeWidth="3" strokeLinecap="round" />
        <circle cx="14" cy="-25" r="3.5" className="fill-muted" />
      </g>
    </svg>
  );
}
