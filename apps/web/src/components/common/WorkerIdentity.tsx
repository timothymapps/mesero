// Who a worker is, for restaurant-side lists: photo (or initials), "Sofía T.", rating, position and cuisine chips.
// Built on Avatar; the rating is "★ 4.8 (12)" in es-PR number format, or "Nuevo" when nobody has rated them yet.
import { POSITION_LABELS, type WorkerSummaryDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { workerName } from 'components/find-staff/format';
import { Avatar } from './Avatar';
import { CuisineChips } from './CuisineChips';

const ratingFormat = new Intl.NumberFormat('es-PR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Rating line: "★ 4.8 (12)", or "Nuevo" when the worker has no ratings. */
export function WorkerRatingLine({ ratingAvg, ratingCount }: Pick<WorkerSummaryDto, 'ratingAvg' | 'ratingCount'>) {
  if (ratingAvg === null || ratingCount === 0) {
    return <span className="text-sm font-medium text-gray-700">{esPR.offers.owner.ratingNew}</span>;
  }
  return <span className="text-sm text-gray-700">{`★ ${ratingFormat.format(ratingAvg)} (${ratingCount})`}</span>;
}

/** Position chips, using the Spanish position labels. */
export function PositionChips({ positions }: { positions: WorkerSummaryDto['positions'] }) {
  return (
    <ul className="flex flex-wrap gap-1">
      {positions.map((code) => (
        <li key={code} className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
          {POSITION_LABELS[code] ?? code}
        </li>
      ))}
    </ul>
  );
}

/** Avatar, name, rating and positions of one worker. The heading is an h3 inside the caller's card. */
export function WorkerIdentity({ worker }: { worker: WorkerSummaryDto }) {
  const name = workerName(worker);
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar src={worker.photoUrl} name={name} />
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="text-base font-semibold text-gray-900">{name}</h3>
        <WorkerRatingLine ratingAvg={worker.ratingAvg} ratingCount={worker.ratingCount} />
        <PositionChips positions={worker.positions} />
        <CuisineChips cuisineTypes={worker.cuisineTypes} />
      </div>
    </div>
  );
}
