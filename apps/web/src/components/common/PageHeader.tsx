import type { ReactNode } from 'react';
import { cn } from 'lib/utils';

/**
 * Compact page header for signed-in screens (M12): a warm surface with the page title in the display face, an
 * optional subtitle, and the page's existing primary action on the right. Pass the same copy the page used before.
 */
export default function PageHeader({
  title,
  subtitle,
  action,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        'mb-6 flex flex-wrap items-start justify-between gap-4 rounded-panel bg-warm px-5 py-4',
        className,
      )}
    >
      <div className="min-w-0">
        <h1 className="font-display text-3xl font-bold leading-tight text-ink">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </header>
  );
}
