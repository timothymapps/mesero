import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';
import { COMPANY_INFO } from 'constants/companyInfo';

export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-gray-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-6 py-8 md:flex-row md:items-center md:justify-between lg:px-8">
        <p className="text-center text-sm text-gray-500 md:text-left">
          &copy; {year} {COMPANY_INFO.name}. {esPR.footer.rights}
        </p>
        <nav aria-label={esPR.footer.terms} className="flex justify-center gap-6 text-sm">
          <Link href="/terminos" className="text-gray-500 hover:text-gray-900">
            {esPR.footer.terms}
          </Link>
          <Link href="/privacidad" className="text-gray-500 hover:text-gray-900">
            {esPR.footer.privacy}
          </Link>
        </nav>
      </div>
    </footer>
  );
}
