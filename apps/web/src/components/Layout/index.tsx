import type { ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import Header from '../Header';
import Footer from '../Footer';
import PageTransition from './PageTransition';

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2"
      >
        {esPR.common.skipToContent}
      </a>
      <Header />
      {/* T1811: the content cross-fades between public pages; the header (vt-site-header) stays still. */}
      <PageTransition>
        <main id="contenido" className="flex-1">
          {children}
        </main>
      </PageTransition>
      <Footer />
    </div>
  );
}
