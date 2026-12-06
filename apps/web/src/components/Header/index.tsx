import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';
import { COMPANY_INFO } from 'constants/companyInfo';
import AccountLinks from './AccountLinks';
import MobileMenu from './MobileMenu';
import Wordmark from './Wordmark';

// "Cómo funciona" points at the homepage section (T1201 anchor), so it works from any public page.
const navItems = [
  { href: '/', label: esPR.nav.home },
  { href: '/gigs', label: esPR.nav.gigs },
  { href: '/#como-funciona', label: esPR.nav.howItWorks },
  { href: '/about', label: esPR.nav.about },
];

/** Slim cream header (M12). Not sticky: it scrolls away, as it did before. Every tap target is at least 44 px. */
export default function Header() {
  return (
    <header className="vt-site-header relative border-b border-divider bg-canvas">
      <nav
        aria-label={COMPANY_INFO.name}
        className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-2 sm:px-6 lg:px-8"
      >
        <Wordmark />

        <div className="hidden items-center gap-x-6 lg:flex">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="inline-flex min-h-11 items-center text-sm font-semibold text-ink underline-offset-4 hover:text-cobalt hover:underline"
            >
              {item.label}
            </Link>
          ))}
          <AccountLinks variant="desktop" />
        </div>

        <MobileMenu
          items={navItems}
          openLabel={esPR.nav.openMenu}
          closeLabel={esPR.nav.closeMenu}
        />
      </nav>
    </header>
  );
}
