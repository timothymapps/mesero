'use client';

// Page-to-page transition (T1811), following node_modules/next/dist/docs/app/guides/view-transitions.md. Next.js
// navigations (<Link>, router.push/replace) are React Transitions, so a <ViewTransition> keyed by the pathname exits
// with the old page and enters with the new one: the old content fades out, the new one fades in and rises a little
// (classes `page-exit` / `page-enter`, styles/view-transitions.css). One wrapper in the shells instead of one per
// page.tsx (the guide's per-page form): layouts persist, so the key is what makes enter/exit fire.
// - `default="none"`: router.refresh() after a Server Action, Suspense reveals and query-only changes (?detalle=)
//   keep the same key and do not animate.
// - Browser Back/Forward: React skips view transitions on popstate, so history navigation stays instant.
// - No View Transitions support, or reduced motion (CSS in view-transitions.css): the page swaps instantly.
import { ViewTransition, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';

export default function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <ViewTransition key={pathname} enter="page-enter" exit="page-exit" default="none">
      {children}
    </ViewTransition>
  );
}
