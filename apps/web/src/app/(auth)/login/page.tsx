import type { Metadata } from 'next';
import { esPR } from '@mesero/ui/i18n';
import { SignInPanel } from 'components/auth/SignInPanel';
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

      <SignInPanel next={next} />
    </div>
  );
}
