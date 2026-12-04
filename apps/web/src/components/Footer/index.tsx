import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';
import { COMPANY_INFO } from 'constants/companyInfo';

/** Footer on the warm cream band (M12). The legal links and their destinations are unchanged. */
export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-divider bg-warm">
      <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
        <p className="text-center text-sm text-muted-foreground md:text-left">
          &copy; {year} {COMPANY_INFO.name}. {esPR.footer.rights}
        </p>
        <nav aria-label={esPR.footer.terms} className="flex flex-wrap justify-center gap-x-6">
          <Link
            href="/terminos"
            className="inline-flex min-h-11 items-center text-sm font-medium text-ink underline-offset-4 hover:underline"
          >
            {esPR.footer.terms}
          </Link>
          <Link
            href="/privacidad"
            className="inline-flex min-h-11 items-center text-sm font-medium text-ink underline-offset-4 hover:underline"
          >
            {esPR.footer.privacy}
          </Link>
        </nav>
      </div>
    </footer>
  );
}
