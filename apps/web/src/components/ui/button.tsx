import type { ComponentProps } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'lib/utils';

// shadcn/ui Button with the brand variants (style guide): `default` cobalt for app actions, `marketing` flag red for
// public calls to action, `outline` navy for secondary/cancel, `destructive` red for destructive actions only,
// `destructive-soft` a lighter red for destructive actions that are easy to redo.
// Focus uses the global 2 px cobalt outline (src/styles/global.css). Every size is at least 44 px tall.
// Micro-interactions (T1812): hover recolours, an enabled button presses to 98% while the visitor has motion enabled
// (`motion-safe:`), and a disabled button has no motion at all (`enabled:` press, `disabled:transition-none`).
export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-control text-sm font-semibold transition-motion-control motion-safe:enabled:active:scale-[0.98] disabled:pointer-events-none disabled:opacity-60 disabled:transition-none [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow-soft hover:bg-primary-hover',
        marketing: 'bg-marketing text-marketing-foreground shadow-soft hover:bg-marketing-hover',
        outline: 'border-2 border-ink bg-card text-ink hover:bg-accent',
        destructive: 'bg-destructive text-destructive-foreground shadow-soft hover:bg-destructive-hover',
        // Lighter red for destructive actions that are easy to redo (e.g. revoking a calendar link): the Cancelado pair.
        'destructive-soft':
          'border-2 border-status-cancelled-foreground bg-status-cancelled text-status-cancelled-foreground hover:bg-destructive/15',
        ghost: 'text-ink hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'min-h-control px-5 py-2',
        sm: 'min-h-11 px-3 py-1.5',
        lg: 'min-h-14 px-6 py-3 text-base',
        icon: 'size-11',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean };

export function Button({ className, variant, size, asChild = false, type, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      // A plain <button> defaults to "button" so it never submits a form by accident; pass type="submit" to submit.
      {...(asChild ? {} : { type: type ?? 'button' })}
      {...props}
    />
  );
}
