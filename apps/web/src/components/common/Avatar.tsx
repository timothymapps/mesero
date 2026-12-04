'use client';

import { useState } from 'react';

type AvatarProps = {
  /** Remote image URL, or null to show initials. */
  src: string | null;
  /** Used as the image alt text and the initials' aria-label. */
  name: string;
  /** Width and height in pixels. */
  size?: number;
  shape?: 'circle' | 'square';
};

/** Up to two initials: the first letter of the first two words, uppercase. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  const letters = words.map((word) => [...word][0] ?? '').join('');
  return letters.toLocaleUpperCase('es-PR') || '?';
}

/**
 * A square or round picture with a fallback. Shows the image when `src` is set and loads;
 * otherwise (no src, or the image fails to load) shows the initials on a neutral background.
 */
export function Avatar({ src, name, size = 40, shape = 'circle' }: AvatarProps) {
  // Remember which src failed, so a new src gets a fresh attempt without a reset effect.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const shapeClass = shape === 'circle' ? 'rounded-full' : 'rounded-lg';
  const box = { width: size, height: size };

  if (src && src !== failedSrc) {
    return (
      // Remote logo URL: next.config has no image remotePatterns, so a plain img is used.
      <img
        src={src}
        alt={name}
        width={size}
        height={size}
        loading="lazy"
        referrerPolicy="no-referrer"
        style={box}
        className={`${shapeClass} shrink-0 object-cover`}
        onError={() => setFailedSrc(src)}
      />
    );
  }

  return (
    <span
      role="img"
      aria-label={name}
      style={{ ...box, fontSize: Math.round(size * 0.4) }}
      className={`${shapeClass} inline-flex shrink-0 select-none items-center justify-center bg-gray-200 font-semibold text-gray-700`}
    >
      <span aria-hidden="true">{initialsOf(name)}</span>
    </span>
  );
}
