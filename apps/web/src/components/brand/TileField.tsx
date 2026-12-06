// Brand ornament (T1201, moved by T1807). Purely decorative: hidden from assistive technology, never focusable.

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
