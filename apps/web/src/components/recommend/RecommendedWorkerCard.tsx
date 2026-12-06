import { POSITION_LABELS } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Avatar } from 'components/common/Avatar';
import { CuisineChips } from 'components/common/CuisineChips';
import { ViewDetailsButton } from 'components/common/DetailsBrowser';
import { formatRating, workerName } from 'components/find-staff/format';
import { interactiveCardClasses } from 'components/ui/card';
import { cn } from 'lib/utils';
import { ReasonChips } from './ReasonChips';
import type { RankedWorkerDto } from './types';

/** A ranked worker for one posting. Public fields only: first name, last initial, positions, rating and reasons. */
export function RecommendedWorkerCard({ worker }: { worker: RankedWorkerDto }) {
  const owner = esPR.owner.findStaff;
  const positions = worker.positions.map((code) => POSITION_LABELS[code] ?? code);
  return (
    <article className={cn('flex flex-col gap-3 rounded-lg border border-gray-200 bg-white p-4', interactiveCardClasses)}>
      <div className="flex min-w-0 items-center gap-3">
        <Avatar src={worker.photoUrl} name={workerName(worker)} />
        <h2 className="text-base font-semibold text-gray-900">{workerName(worker)}</h2>
      </div>
      <p className="text-sm text-gray-700">
        <span className="font-medium">{owner.ratingLabel}: </span>
        {worker.ratingAvg === null ? owner.ratingNone : `${formatRating(worker.ratingAvg)} (${worker.ratingCount})`}
      </p>
      <p className="text-sm text-gray-700">
        <span className="font-medium">{owner.positionsLabel}: </span>
        {positions.join(', ')}
      </p>
      <CuisineChips cuisineTypes={worker.cuisineTypes} />
      <ReasonChips reasons={worker.reasons} />
      <div>
        <ViewDetailsButton id={worker.userId} name={workerName(worker)} />
      </div>
    </article>
  );
}
