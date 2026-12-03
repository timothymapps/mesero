import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';
import { COMPANY_INFO } from 'constants/companyInfo';
import MobileMenu from './MobileMenu';

const navItems = [
  { href: '/', label: esPR.nav.home },
  { href: '/gigs', label: esPR.nav.gigs },
  { href: '/about', label: esPR.nav.about },
];

const loginItem = { href: '/login', label: esPR.nav.login };

export default function Header() {
  return (
    <header className="relative border-b border-gray-200 bg-white">
      <nav
        aria-label={COMPANY_INFO.name}
        className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4 lg:px-8"
      >
        <Link href="/" className="text-lg font-bold tracking-tight text-gray-900">
          {COMPANY_INFO.name}
        </Link>

        <div className="hidden items-center gap-x-8 lg:flex">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-sm font-semibold leading-6 text-gray-900 hover:text-indigo-600"
            >
              {item.label}
            </Link>
          ))}
          <Link
            href={loginItem.href}
            className="rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-500"
          >
            {loginItem.label}
          </Link>
        </div>

        <MobileMenu
          items={navItems}
          loginItem={loginItem}
          openLabel={esPR.nav.openMenu}
          closeLabel={esPR.nav.closeMenu}
        />
      </nav>
    </header>
  );
}
