import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// tailwind-merge only knows Tailwind's default scale; teach it the brand theme keys from tailwind.config.ts so
// `cn('rounded-control', 'rounded-full')` and friends resolve like any other conflict.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      rounded: [{ rounded: ['control', 'panel'] }],
      shadow: [{ shadow: ['soft', 'overlay'] }],
      h: [{ h: ['control'] }],
      'min-h': [{ 'min-h': ['control'] }],
    },
  },
});

/** shadcn/ui class helper: conditional classes, with later Tailwind utilities overriding earlier conflicting ones. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
