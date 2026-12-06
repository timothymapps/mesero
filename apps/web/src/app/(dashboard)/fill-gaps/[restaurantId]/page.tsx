// Owner/manager view (T606): ranked workers for one of the restaurant's open postings (FILL_GAPS). Read-only: the
// offer button arrives with T610. Public fields only (first name, last initial, positions, rating, reasons).
import { notFound } from 'next/navigation';
import type { PostingDto, ShiftDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { DetailsBrowser } from 'components/common/DetailsBrowser';
import { OpenShiftsToPost } from 'components/fill-gaps/OpenShiftsToPost';
import { canPostAsGig } from 'components/schedule/gig/post-as-gig';
import { workerCardDetailEntry } from 'components/find-staff/details';
import { gapsErrorMessage } from 'components/recommend/errors';
import { PostingPicker } from 'components/recommend/PostingPicker';
import { ReasonChips } from 'components/recommend/ReasonChips';
import type { RankedWorkerDto } from 'components/recommend/types';
import { RecommendedWorkerCard } from 'components/recommend/RecommendedWorkerCard';
import { requireUser } from 'lib/session';
import { AuthzError, requireMembership } from '../../../../server/authz';
import { marketplace, restaurantContext, ServiceError, ServiceUnavailableError, workforce } from '../../../../server/clients';

export const metadata = { title: esPR.recommend.fillGaps.title };

/** Open schedule shifts offered for "Publicar como gig" (T1505): the next two weeks. */
const OPEN_SHIFT_DAYS = 14;

type FillGapsPageProps = {
  params: Promise<{ restaurantId: string }>;
  searchParams: Promise<{ posting?: string | string[] }>;
};

export default async function FillGapsPage({ params, searchParams }: FillGapsPageProps) {
  const { restaurantId } = await params;
  const sp = await searchParams;
  const user = await requireUser();

  let membership: Awaited<ReturnType<typeof requireMembership>>['membership'];
  try {
    ({ membership } = await requireMembership(restaurantId, ['OWNER', 'MANAGER']));
  } catch (error) {
    if (error instanceof AuthzError) notFound();
    throw error;
  }

  const copy = esPR.recommend.fillGaps;
  const basePath = `/fill-gaps/${restaurantId}`;
  const ctx = restaurantContext({ userId: user.id, restaurantId, role: membership.role });
  const picked = Array.isArray(sp.posting) ? sp.posting[0] : sp.posting;

  let message: string | null = null;
  let postings: PostingDto[] = [];
  try {
    // The engine only ranks postings that have not started yet; the owner list may still contain older ones.
    const now = Date.now();
    postings = (await marketplace().listPostings(ctx, { restaurantId, status: 'OPEN' })).filter((p) => Date.parse(p.startAt) > now);
  } catch (error) {
    if (error instanceof ServiceError) message = gapsErrorMessage(error.code);
    else if (error instanceof ServiceUnavailableError) message = gapsErrorMessage(null);
    else throw error;
  }

  // T1505: open schedule shifts not posted yet. Advisory: a Workforce failure only hides this list.
  let openShifts: ShiftDto[] = [];
  try {
    const now = new Date();
    const to = new Date(now.getTime() + OPEN_SHIFT_DAYS * 86_400_000);
    const page = await workforce().listShifts(ctx, { restaurantId, from: now.toISOString(), to: to.toISOString(), open: true, limit: 100 });
    openShifts = page.items.filter((s) => s.restaurantId === restaurantId && canPostAsGig(s, now));
  } catch (error) {
    if (!(error instanceof ServiceError) && !(error instanceof ServiceUnavailableError)) throw error;
  }

  const chosen = postings.find((p) => p.id === picked) ?? postings[0] ?? null;
  let workers: RankedWorkerDto[] = [];
  if (chosen && !message) {
    try {
      workers = await marketplace().recommendGaps(ctx, chosen.id);
    } catch (error) {
      if (error instanceof ServiceError) message = gapsErrorMessage(error.code);
      else if (error instanceof ServiceUnavailableError) message = gapsErrorMessage(null);
      else throw error;
    }
  }

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{copy.title}</h1>
        <p className="text-sm text-gray-600">{copy.subtitle}</p>
      </header>

      {message ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {message}
        </p>
      ) : null}

      {!message && postings.length === 0 ? <p className="text-sm text-gray-600">{copy.noPostings}</p> : null}

      <OpenShiftsToPost restaurantId={restaurantId} shifts={openShifts} />

      {postings.length > 0 ? (
        <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
          <PostingPicker basePath={basePath} postings={postings} selectedId={chosen?.id ?? null} />
          <div className="flex flex-col gap-4">
            {!message && chosen && workers.length === 0 ? <p className="text-sm text-gray-600">{copy.empty}</p> : null}
            {workers.length > 0 ? (
              <DetailsBrowser
                entries={workers.map((worker) => workerCardDetailEntry(worker, { extra: <ReasonChips reasons={worker.reasons} /> }))}
              >
                <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {workers.map((worker) => (
                    <li key={worker.userId}>
                      <RecommendedWorkerCard worker={worker} />
                    </li>
                  ))}
                </ul>
              </DetailsBrowser>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
