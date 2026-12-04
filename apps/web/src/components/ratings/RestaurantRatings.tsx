// The restaurant's shifts: CONFIRMED shifts whose start has passed can be marked as worked; COMPLETED shifts can be
// rated, the worker blocked or reported. Shifts that have not started yet are not listed here.
import type { MatchDto, RatingDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Avatar } from 'components/common/Avatar';
import { workerName } from 'components/find-staff/format';
import { BlockButton } from './BlockButton';
import { CompleteMatchButton } from './CompleteMatchButton';
import { shiftLabel } from './format';
import { MatchRatingForm } from './MatchRatingForm';
import { ReportForm } from './ReportForm';

const copy = esPR.ratings;

export interface RestaurantRatingsProps {
  restaurantId: string;
  /** Shifts of the restaurant, or null when Marketplace could not be reached. */
  matches: MatchDto[] | null;
  /** The restaurant's own rating per COMPLETED match id (null when not rated yet). */
  ratings: Record<string, RatingDto | null>;
  /** The current time as an ISO string; a CONFIRMED shift can be marked once its start has passed. */
  now: string;
}

export function RestaurantRatings({ restaurantId, matches, ratings, now }: RestaurantRatingsProps) {
  if (matches === null) return <p role="alert" className="text-sm text-red-700">{copy.unavailable}</p>;
  const nowMs = Date.parse(now);
  const actionable = matches.filter(
    (m) => m.status === 'COMPLETED' || (m.status === 'CONFIRMED' && Date.parse(m.startAt) <= nowMs),
  );
  if (actionable.length === 0) return <p className="text-sm text-gray-600">{copy.emptyRestaurant}</p>;
  return (
    <ul className="flex flex-col gap-6">
      {actionable.map((m) => (
        <li key={m.id} className="flex flex-col gap-3 rounded-lg border border-gray-200 p-4">
          {m.worker ? (
            <div className="flex min-w-0 items-center gap-3">
              <Avatar src={m.worker.photoUrl} name={workerName(m.worker)} />
              <div className="flex min-w-0 flex-col">
                <p className="text-sm font-semibold text-gray-900">{workerName(m.worker)}</p>
                <p className="text-sm text-gray-600">{shiftLabel(m.startAt)}</p>
              </div>
            </div>
          ) : (
            <p className="text-sm font-medium text-gray-900">{shiftLabel(m.startAt)}</p>
          )}
          {m.status === 'CONFIRMED' ? (
            <CompleteMatchButton restaurantId={restaurantId} matchId={m.id} />
          ) : (
            <>
              <MatchRatingForm side="restaurant" restaurantId={restaurantId} matchId={m.id} existing={ratings[m.id] ?? null} />
              <BlockButton kind="worker" restaurantId={restaurantId} workerUserId={m.workerUserId} />
              <ReportForm side="restaurant" restaurantId={restaurantId} workerUserId={m.workerUserId} />
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
