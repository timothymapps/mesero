import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { COMPANY_INFO } from 'constants/companyInfo';
import '../styles/global.css';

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
    <html lang="es-PR">
      <body className="min-h-screen bg-white text-gray-900 antialiased">{children}</body>
    </html>
  );
}
