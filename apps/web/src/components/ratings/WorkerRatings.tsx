// The worker's completed shifts: a rating form per shift (or the rating they already gave), block and report.
import type { MatchDto, RatingDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { BlockButton } from './BlockButton';
import { MatchRatingForm } from './MatchRatingForm';
import { ReportForm } from './ReportForm';
import { matchLabel } from './format';

const copy = esPR.ratings;

export interface WorkerRatingsProps {
  /** Completed shifts, or null when Marketplace could not be reached. */
  matches: MatchDto[] | null;
  /** The worker's own rating per match id (null when not rated yet). */
  ratings: Record<string, RatingDto | null>;
  /** Restaurant name per restaurant id (from Core). A missing name falls back to the plain shift time (T1304). */
  restaurantNames?: Record<string, string>;
}

export function WorkerRatings({ matches, ratings, restaurantNames = {} }: WorkerRatingsProps) {
  if (matches === null) return <p role="alert" className="text-sm text-red-700">{copy.unavailable}</p>;
  if (matches.length === 0) return <p className="text-sm text-gray-600">{copy.empty}</p>;
  return (
    <ul className="flex flex-col gap-6">
      {matches.map((m) => (
        <li key={m.id} className="flex flex-col gap-3 rounded-lg border border-gray-200 p-4">
          <p className="text-sm font-medium text-gray-900">{matchLabel(restaurantNames[m.restaurantId], m.startAt)}</p>
          <MatchRatingForm side="worker" restaurantId={m.restaurantId} matchId={m.id} existing={ratings[m.id] ?? null} />
          <BlockButton kind="restaurant" restaurantId={m.restaurantId} />
          <ReportForm side="worker" restaurantId={m.restaurantId} />
        </li>
      ))}
    </ul>
  );
}
