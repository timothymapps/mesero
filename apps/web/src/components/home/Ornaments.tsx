// Decorative art for the homepage (T1201). Purely ornamental: hidden from assistive technology, never focusable,
// never interactive. Colours are the brand tokens (cobalt tile, terracotta, flag-red hibiscus).

/** A hibiscus over a hand-painted cobalt tile: the hero's foreground layer. */
export function HibiscusTile({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false" className={className}>
      <rect x="14" y="14" width="92" height="92" rx="10" className="fill-card stroke-primary" strokeWidth="4" />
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

/** A field of cobalt azulejos, drawn behind the sample panels (never under text). */
export function TileField({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" className={className} width="100%" height="100%">
      <defs>
        <pattern id="home-azulejo" width="64" height="64" patternUnits="userSpaceOnUse">
          <rect width="64" height="64" className="fill-none stroke-primary" strokeWidth="1.5" />
          <g className="fill-none stroke-primary" strokeWidth="2">
            <path d="M32 12 C40 22 40 26 32 32 C24 26 24 22 32 12 Z" />
            <path d="M52 32 C42 40 38 40 32 32 C38 24 42 24 52 32 Z" />
            <path d="M32 52 C24 42 24 38 32 32 C40 38 40 42 32 52 Z" />
            <path d="M12 32 C22 24 26 24 32 32 C26 40 22 40 12 32 Z" />
          </g>
          <g className="fill-terracotta">
            <circle cx="0" cy="0" r="6" />
            <circle cx="64" cy="0" r="6" />
            <circle cx="0" cy="64" r="6" />
            <circle cx="64" cy="64" r="6" />
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#home-azulejo)" />
    </svg>
  );
}
