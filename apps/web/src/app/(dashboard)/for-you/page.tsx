// Worker view (T606): open postings ranked for the signed-in worker (PREFERENCES). Each card links to the gig.
import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';
import { RecommendedPostingCard } from 'components/recommend/RecommendedPostingCard';
import type { RankedPostingDto } from 'components/recommend/types';
import { forYouErrorMessage } from 'components/recommend/errors';
import { requireUser } from 'lib/session';
import { marketplace, ServiceError, ServiceUnavailableError, workerContext } from '../../../server/clients';

export const metadata = { title: esPR.recommend.forYou.title };

export default async function ForYouPage() {
  const user = await requireUser();
  const copy = esPR.recommend.forYou;

  let postings: RankedPostingDto[] = [];
  let message: string | null = null;
  let noProfile = false;
  try {
    postings = await marketplace().recommendForMe(workerContext(user.id));
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'NOT_FOUND') noProfile = true;
    else if (error instanceof ServiceError) message = forYouErrorMessage(error.code);
    else if (error instanceof ServiceUnavailableError) message = forYouErrorMessage(null);
    else throw error;
  }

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

      {!noProfile && !message && postings.length === 0 ? <p className="text-sm text-gray-600">{copy.empty}</p> : null}

      {postings.length > 0 ? (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {postings.map((posting) => (
            <li key={posting.id}>
              <RecommendedPostingCard posting={posting} />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
