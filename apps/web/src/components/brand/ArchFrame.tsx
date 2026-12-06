import type { ReactNode } from 'react';

// The hero's clipping frame (T1201), as the single source of the brand shape: `rounded-panel` (16 px) on every corner
// plus one large top-left arch. There is no bottom-right arch (owner decision, T1807).
//
// Use it for photos and hero art only. Not for forms, tables, dialogs or other UI surfaces.

export type ArchSize = 'sm' | 'md' | 'lg';

// `lg` is the hero's exact arch (6 rem, 10 rem from lg up). `sm` and `md` are proportionate for smaller photo frames.
const ARCH: Record<ArchSize, string> = {
  sm: 'rounded-tl-[2.5rem]',
  md: 'rounded-tl-[4rem]',
  lg: 'rounded-tl-[6rem] lg:rounded-tl-[10rem]',
};

/**
 * A clipping frame with the brand arch. `overflow-clip`, not `hidden`: a hidden box is a scroll container and would
 * capture a view() timeline (see home.css). Children are clipped to the shape. `className` sizes the frame
 * (e.g. `aspect-[4/3]`).
 */
export function ArchFrame({
  size = 'lg',
  className,
  children,
}: {
  size?: ArchSize;
  className?: string;
  children?: ReactNode;
}) {
  const classes = ['relative overflow-clip rounded-panel bg-muted shadow-soft', ARCH[size], className]
    .filter(Boolean)
    .join(' ');
  return <div className={classes}>{children}</div>;
}
