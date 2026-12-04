import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { esPR } from '@mesero/ui/i18n';
import { AcceptTermsForm } from 'components/legal/AcceptTermsForm';
import { db } from 'lib/db';
import { getSession } from 'lib/session';
import { hasAcceptedCurrentTerms } from 'lib/terms-core';

export const metadata: Metadata = {
  title: esPR.legal.accept.title,
};

type AcceptTermsPageProps = {
  searchParams: Promise<{ next?: string | string[] }>;
};

export default async function AcceptTermsPage({ searchParams }: AcceptTermsPageProps) {
  const user = await getSession();
  if (!user) redirect('/login');
  if (await hasAcceptedCurrentTerms(db(), user.id)) redirect('/restaurants');

  const { next: rawNext } = await searchParams;
  const next = Array.isArray(rawNext) ? rawNext[0] : rawNext;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="font-display text-3xl font-[650] leading-tight tracking-tight text-ink">
          {esPR.legal.accept.title}
        </h1>
        <p className="mt-2 text-base text-muted-foreground">{esPR.legal.accept.description}</p>
      </header>
      <AcceptTermsForm next={next} />
    </div>
  );
}
