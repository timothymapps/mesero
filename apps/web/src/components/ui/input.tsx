import type { ComponentProps } from 'react';
import { cn } from 'lib/utils';

/** Shared look of text-like controls: 48 px minimum height, control-border outline, red border when invalid. */
export const controlClasses =
  'w-full min-h-control rounded-control border border-input bg-card px-3 py-2 text-base text-foreground shadow-none placeholder:text-muted-foreground focus:border-primary focus:ring-0 disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-2 aria-[invalid=true]:border-destructive';

export function Input({ className, type = 'text', ...props }: ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        controlClasses,
        'file:mr-3 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground',
        className,
      )}
      {...props}
    />
  );
}
