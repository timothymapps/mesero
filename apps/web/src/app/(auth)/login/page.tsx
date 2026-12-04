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
  // Only a safe ?next= that was passed through unchanged counts as explicit; it overrides the sign-in destination hint.
  const explicitNext = typeof rawNext === 'string' && next === rawNext ? rawNext : null;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="font-display text-3xl font-[650] leading-tight tracking-tight text-ink">{esPR.auth.title}</h1>
        <p className="mt-2 text-base text-muted-foreground">{esPR.auth.subtitle}</p>
      </header>

      <SignInPanel next={next} explicitNext={explicitNext} />
    </div>
  );
}
