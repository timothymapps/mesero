import type { ComponentProps } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'lib/utils';

// shadcn/ui Badge. The status variants are the style guide's pill pairs; StatusPill (components/common) maps app
// states onto them and always renders a text label, so colour is never the only cue.
export const badgeVariants = cva(
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        outline: 'border-ink text-ink',
        destructive: 'border-transparent bg-destructive text-destructive-foreground',
        open: 'border-status-open-foreground/30 bg-status-open text-status-open-foreground',
        confirmed: 'border-status-confirmed-foreground/30 bg-status-confirmed text-status-confirmed-foreground',
        pending: 'border-status-pending-foreground/30 bg-status-pending text-status-pending-foreground',
        cancelled: 'border-status-cancelled-foreground/30 bg-status-cancelled text-status-cancelled-foreground',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

export type BadgeProps = ComponentProps<'span'> & VariantProps<typeof badgeVariants>;

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}
