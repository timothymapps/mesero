import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';
import { COMPANY_INFO } from 'constants/companyInfo';
import { Button } from 'components/ui/button';
import { HOME_LINKS } from './links';

/** Closing band: the tagline and the two ways in (sign in, or browse the public gigs board). Static. */
export function ClosingBand() {
  return (
    <section aria-labelledby="cierre-titulo" className="border-t border-border bg-warm">
      <div className="mx-auto flex max-w-7xl flex-col items-start gap-8 px-6 py-16 lg:flex-row lg:items-center lg:justify-between lg:px-8">
        <h2 id="cierre-titulo" className="max-w-2xl font-display text-3xl font-[650] tracking-tight text-ink sm:text-4xl">
          {COMPANY_INFO.tagline}
        </h2>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <Button asChild variant="marketing" size="lg" className="w-full sm:w-auto">
            <Link href={HOME_LINKS.signIn}>{esPR.home.ctaPrimary}</Link>
          </Button>
          <Button asChild variant="outline" size="lg" className="w-full sm:w-auto">
            <Link href={HOME_LINKS.gigs}>{esPR.gigs.boardTitle}</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
