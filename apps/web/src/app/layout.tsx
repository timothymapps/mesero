import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Fraunces, Instrument_Sans } from 'next/font/google';
import { COMPANY_INFO } from 'constants/companyInfo';
import '../styles/global.css';
import '../styles/view-transitions.css';

// Brand type (M12 style guide): Instrument Sans for the UI (`font-sans`, the default) and Fraunces, a variable
// font, for public display headings at 650-700 (`font-display font-[650]` or `font-display font-bold`). Both are
// self-hosted by next/font; the CSS variables are read by tailwind.config.ts.
const instrumentSans = Instrument_Sans({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-instrument-sans',
  fallback: ['system-ui', 'sans-serif'],
});

const fraunces = Fraunces({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-fraunces',
  fallback: ['Georgia', 'serif'],
  preload: false,
});

export const metadata: Metadata = {
  title: { default: COMPANY_INFO.name, template: `%s · ${COMPANY_INFO.name}` },
  description: 'Turnos, personal y gigs para restaurantes en Puerto Rico.',
  applicationName: COMPANY_INFO.name,
  manifest: '/site.webmanifest',
  icons: { icon: '/favicon-32x32.png', apple: '/apple-touch-icon.png' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = { themeColor: '#000000' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es-PR" className={`${instrumentSans.variable} ${fraunces.variable}`}>
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">{children}</body>
    </html>
  );
}
