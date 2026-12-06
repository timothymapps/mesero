import type { ComponentProps, ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { cn } from 'lib/utils';

/**
 * A placeholder block for loading states (T1812). It pulses with `animate-pulse`; under reduced motion the global
 * rule in `global.css` ends the pulse at once, so the block just shows at rest. Always `aria-hidden`: the enclosing
 * LoadingRegion is what assistive technology announces.
 */
export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return <div aria-hidden="true" data-slot="skeleton" className={cn('animate-pulse rounded-control bg-muted', className)} {...props} />;
}

/**
 * Wraps a route's skeleton: one polite live region marked busy, with a screen-reader label (es-PR "Cargando…").
 * Use it as the root of every `loading.tsx` so the placeholder is announced once and the page swap is quiet.
 */
export function LoadingRegion({ children, className, label = esPR.common.loading }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" aria-label={label} className={cn('flex flex-col gap-6', className)}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}
