// Worker view (T606): open postings ranked for the signed-in worker (PREFERENCES). Each card links to the gig.
// Gigs outside the worker's preferences come after the ones that fit, marked with why (T1306); `?solo=1` keeps
// only the ones within preferences.
import type { ReactNode } from 'react';
import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';
import { DetailsBrowser } from 'components/common/DetailsBrowser';
import { gigDetailEntry } from 'components/gigs/details';
import type { MismatchPrefs } from 'components/recommend/mismatches';
import { RecommendedPostingCard } from 'components/recommend/RecommendedPostingCard';
import { buttonVariants } from 'components/ui/button';
import type { RankedPostingDto } from 'components/recommend/types';
import { forYouErrorMessage } from 'components/recommend/errors';
import { requireUser } from 'lib/session';
import { marketplace, ServiceError, ServiceUnavailableError, workerContext } from '../../../server/clients';

export const metadata = { title: esPR.recommend.forYou.title };

type ForYouPageProps = { searchParams: Promise<{ solo?: string | string[] }> };

export default async function ForYouPage({ searchParams }: ForYouPageProps) {
  const user = await requireUser();
  const copy = esPR.recommend.forYou;
  const solo = (await searchParams).solo === '1';

  let postings: RankedPostingDto[] = [];
  let prefs: MismatchPrefs | null = null;
  let message: string | null = null;
  let noProfile = false;
  try {
    const ctx = workerContext(user.id);
    // The profile only adds the numbers to the "fuera de tus preferencias" lines: without it they fall back to labels.
    const [ranked, profile] = await Promise.all([marketplace().recommendForMe(ctx), marketplace().myProfile(ctx).catch(() => null)]);
    postings = ranked;
    prefs = profile;
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'NOT_FOUND') noProfile = true;
    else if (error instanceof ServiceError) message = forYouErrorMessage(error.code);
    else if (error instanceof ServiceUnavailableError) message = forYouErrorMessage(null);
    else throw error;
  }

  const hasFlagged = postings.some((p) => p.mismatches.length > 0);
  const shown = solo ? postings.filter((p) => p.mismatches.length === 0) : postings;

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{copy.title}</h1>
        <p className="text-sm text-gray-600">{copy.subtitle}</p>
      </header>

      {noProfile ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-gray-200 bg-white p-4">
          <p className="text-sm text-gray-800">{copy.noProfile}</p>
          <Link href="/me/profile" className="text-sm font-medium text-gray-900 underline">
            {copy.goToProfile}
          </Link>
        </div>
      ) : null}

      {message ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {message}
        </p>
      ) : null}

      {hasFlagged || solo ? (
        <nav aria-label={copy.filterLabel} className="flex flex-wrap gap-2">
          <FilterLink href="/for-you" current={!solo}>
            {copy.showAll}
          </FilterLink>
          <FilterLink href="/for-you?solo=1" current={solo}>
            {copy.onlyWithinPreferences}
          </FilterLink>
        </nav>
      ) : null}

      {!noProfile && !message && shown.length === 0 ? (
        <p className="text-sm text-gray-600">{solo && postings.length > 0 ? copy.emptyWithinPreferences : copy.empty}</p>
      ) : null}

      {shown.length > 0 ? (
        // T1702: the worker is signed in here, so the sheet's Aplicar is the real ApplyButton.
        <DetailsBrowser entries={shown.map((posting) => gigDetailEntry(posting, true))}>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((posting) => (
              <li key={posting.id}>
                <RecommendedPostingCard posting={posting} prefs={prefs} />
              </li>
            ))}
          </ul>
        </DetailsBrowser>
      ) : null}
    </section>
  );
}

function FilterLink({ href, current, children }: { href: string; current: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={current ? 'page' : undefined}
      className={buttonVariants({ variant: current ? 'default' : 'outline', size: 'sm' })}
    >
      {children}
    </Link>
  );
}
