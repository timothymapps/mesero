import type { Metadata } from 'next';
import { esPR } from '@mesero/ui/i18n';
import { GoogleButton } from 'components/auth/GoogleButton';
import { PhoneSignInForm } from 'components/auth/PhoneSignInForm';
import { safeNext } from 'components/auth/safe-next';

export const metadata: Metadata = {
  title: esPR.auth.metaTitle,
};

type LoginPageProps = {
  searchParams: Promise<{ next?: string | string[] }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { next: rawNext } = await searchParams;
  const next = safeNext(rawNext);

  return (
    <div className="flex flex-col gap-6">
      <header className="text-center">
        <h1 className="text-xl font-semibold text-gray-900">{esPR.auth.title}</h1>
        <p className="mt-1 text-sm text-gray-600">{esPR.auth.subtitle}</p>
      </header>

      <GoogleButton next={next} />

      <div className="flex items-center gap-3 text-xs uppercase text-gray-500" aria-hidden="true">
        <span className="h-px flex-1 bg-gray-200" />
        {esPR.auth.or}
        <span className="h-px flex-1 bg-gray-200" />
      </div>

      <section aria-labelledby="phone-sign-in-title" className="flex flex-col gap-3">
        <h2 id="phone-sign-in-title" className="sr-only">
          {esPR.auth.phone.sectionTitle}
        </h2>
        <PhoneSignInForm next={next} />
      </section>
    </div>
  );
}
