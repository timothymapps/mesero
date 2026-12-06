import type { ComponentProps } from 'react';
import { cn } from 'lib/utils';

/**
 * Hover lift for a card that is interactive or holds a primary action (T1812). The lift (1 px) moves only under
 * `motion-safe:`; the shadow change is not movement, so it stays for everyone. The focus ring comes from the global
 * `:focus-visible` outline on the card's action, so keyboard focus looks the same on every card.
 */
export const interactiveCardClasses =
  'transition-motion-control hover:shadow-overlay motion-safe:hover:-translate-y-px';

// White panel on the ivory canvas, 16 px corners, soft shadow (style guide: forms on white panels).
export function Card({ className, interactive = false, ...props }: ComponentProps<'div'> & { interactive?: boolean }) {
  return (
    <div
      data-slot="card"
      className={cn(
        'rounded-panel border border-border bg-card text-card-foreground shadow-soft',
        interactive && interactiveCardClasses,
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="card-header" className={cn('flex flex-col gap-1.5 p-6', className)} {...props} />;
}

export function CardTitle({ className, ...props }: ComponentProps<'h3'>) {
  return <h3 data-slot="card-title" className={cn('text-xl font-semibold leading-tight', className)} {...props} />;
}

export function CardDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p data-slot="card-description" className={cn('text-sm text-muted-foreground', className)} {...props} />;
}

export function CardContent({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('p-6 pt-0', className)} {...props} />;
}

export function CardFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="card-footer" className={cn('flex items-center gap-3 p-6 pt-0', className)} {...props} />;
}
