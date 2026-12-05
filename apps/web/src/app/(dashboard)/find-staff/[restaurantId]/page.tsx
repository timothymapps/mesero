import Link from 'next/link';
import { notFound } from 'next/navigation';
import { POSITION_LABELS, type WorkerCardDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { DetailsBrowser } from 'components/common/DetailsBrowser';
import { formatWindow } from 'components/gigs/format';
import { workerCardDetailEntry } from 'components/find-staff/details';
import { findStaffErrorMessage } from 'components/find-staff/errors';
import { FindStaffFilters } from 'components/find-staff/FindStaffFilters';
import { hrefWithCursor, parseFilters, readFilterValues, type SearchParamsLike } from 'components/find-staff/query';
import { WorkerCard } from 'components/find-staff/WorkerCard';
import type { OpenPostingOption } from 'components/offers/OfferWorkerControl';
import { requireUser } from 'lib/session';
import { AuthzError, requireMembership } from 'server/authz';
import { marketplace, restaurantContext, ServiceError, ServiceUnavailableError } from 'server/clients';

export const metadata = { title: esPR.owner.findStaff.title };

type FindStaffPageProps = {
  params: Promise<{ restaurantId: string }>;
  searchParams: Promise<SearchParamsLike>;
};

export default async function FindStaffPage({ params, searchParams }: FindStaffPageProps) {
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

  const copy = esPR.owner.findStaff;
  const basePath = `/find-staff/${restaurantId}`;
  const values = readFilterValues(sp);
  const parsed = parseFilters(values);
  const cursorParam = Array.isArray(sp.cursor) ? sp.cursor[0] : sp.cursor;
  const cursor = cursorParam?.trim() ? cursorParam.trim() : undefined;

  let message: string | null = null;
  let items: WorkerCardDto[] = [];
  let nextCursor: string | null = null;

  if (!parsed.ok) {
    message = copy.errors.filters;
  } else {
    try {
      const page = await marketplace().searchWorkers(
        restaurantContext({ userId: user.id, restaurantId, role: membership.role }),
        { ...parsed.query, restaurantId, cursor },
      );
      items = page.items;
      nextCursor = page.nextCursor;
    } catch (error) {
      if (error instanceof ServiceError) message = findStaffErrorMessage(error.code);
      else if (error instanceof ServiceUnavailableError) message = findStaffErrorMessage(null);
      else throw error;
    }
  }

  // Open postings for the "Ofrecer turno" control. A failed lookup hides the control instead of showing an empty list.
  let offerPostings: OpenPostingOption[] | null = null;
  try {
    const open = await marketplace().listPostings(restaurantContext({ userId: user.id, restaurantId, role: membership.role }), {
      restaurantId,
      status: 'OPEN',
    });
    offerPostings = open.map((p) => ({ id: p.id, label: `${POSITION_LABELS[p.positionCode]} · ${formatWindow(p.startAt, p.endAt)}` }));
  } catch (error) {
    if (!(error instanceof ServiceError) && !(error instanceof ServiceUnavailableError)) throw error;
  }

  const offerFor = offerPostings ? { restaurantId, postings: offerPostings } : undefined;

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{copy.title}</h1>
        <p className="text-sm text-gray-600">{copy.subtitle}</p>
      </header>

      <FindStaffFilters action={basePath} values={values} />

      {message ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {message}
        </p>
      ) : null}

      {!message && items.length === 0 ? <p className="text-sm text-gray-600">{copy.empty}</p> : null}

      {items.length > 0 ? (
        <DetailsBrowser entries={items.map((worker) => workerCardDetailEntry(worker, { offer: offerFor }))}>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((worker) => (
              <li key={worker.userId}>
                <WorkerCard worker={worker} offer={offerFor} />
              </li>
            ))}
          </ul>
        </DetailsBrowser>
      ) : null}

      {nextCursor ? (
        <Link href={hrefWithCursor(basePath, values, nextCursor)} className="text-sm text-gray-900 underline">
          {copy.more}
        </Link>
      ) : null}
    </section>
  );
}
