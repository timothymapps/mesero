import { notFound } from 'next/navigation';
import { POSITION_LABELS, type PositionDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { AddCommonPositionsButton } from 'components/positions/AddCommonPositionsButton';
import { PositionForm } from 'components/positions/PositionForm';
import { PositionRow } from 'components/positions/PositionRow';
import { requireUser } from 'lib/session';
import { AuthzError, requireMembership } from '../../../../../server/authz';
import { restaurantContext, ServiceError, ServiceUnavailableError, workforce } from '../../../../../server/clients';

export const metadata = { title: esPR.owner.positions.title };

type PositionsPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ nuevo?: string | string[] }>;
};

export default async function RestaurantPositionsPage({ params, searchParams }: PositionsPageProps) {
  const { id } = await params;
  // `nuevo=1` is set by the new-restaurant form: show the welcome line and emphasize the common-positions button.
  const { nuevo } = await searchParams;
  const isNew = nuevo === '1';
  const user = await requireUser();

  // OWNER and MANAGER only. STAFF and non-members get a 404, as on the offers page.
  let membership: Awaited<ReturnType<typeof requireMembership>>['membership'];
  try {
    ({ membership } = await requireMembership(id, ['OWNER', 'MANAGER']));
  } catch (error) {
    if (error instanceof AuthzError) notFound();
    throw error;
  }

  const copy = esPR.owner.positions;
  const ctx = restaurantContext({ userId: user.id, restaurantId: id, role: membership.role });
  let positions: PositionDto[] = [];
  let loadFailed = false;
  try {
    ({ items: positions } = await workforce().listPositions(ctx, { restaurantId: id, includeArchived: true }));
  } catch (error) {
    if (!(error instanceof ServiceError) && !(error instanceof ServiceUnavailableError)) throw error;
    loadFailed = true;
  }

  const active = positions.filter((p) => !p.archived).sort((a, b) => POSITION_LABELS[a.code].localeCompare(POSITION_LABELS[b.code], 'es-PR'));
  const archived = positions.filter((p) => p.archived);

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{copy.title}</h1>
        <p className="text-sm text-gray-600">{copy.subtitle}</p>
      </header>

      {loadFailed ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {copy.errors.unavailable}
        </p>
      ) : null}

      {isNew ? <p className="text-base font-medium text-gray-900">{copy.welcome}</p> : null}

      <AddCommonPositionsButton restaurantId={id} emphasized={isNew} />

      <PositionForm restaurantId={id} />

      <section aria-labelledby="active-positions-title" className="flex flex-col gap-3">
        <h2 id="active-positions-title" className="text-base font-semibold text-gray-900">
          {copy.activeTitle}
        </h2>
        {active.length === 0 && !loadFailed ? <p className="text-sm text-gray-600">{copy.activeEmpty}</p> : null}
        <ul className="grid gap-3">
          {active.map((position) => (
            <PositionRow key={position.id} restaurantId={id} position={position} />
          ))}
        </ul>
      </section>

      <details className="rounded-lg border border-gray-200 bg-white p-4">
        <summary className="cursor-pointer text-sm font-medium text-gray-900">
          {copy.archivedSummary} ({archived.length})
        </summary>
        {archived.length === 0 ? (
          <p className="mt-3 text-sm text-gray-600">{copy.archivedEmpty}</p>
        ) : (
          <ul className="mt-3 grid gap-3">
            {archived.map((position) => (
              <PositionRow key={position.id} restaurantId={id} position={position} />
            ))}
          </ul>
        )}
      </details>
    </section>
  );
}
