import { POSITION_LABELS, type WorkerCardDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Avatar } from 'components/common/Avatar';
import { CuisineChips } from 'components/common/CuisineChips';
import { ViewDetailsButton } from 'components/common/DetailsBrowser';
import { OfferWorkerControl, type OpenPostingOption } from 'components/offers/OfferWorkerControl';
import { interactiveCardClasses } from 'components/ui/card';
import { cn } from 'lib/utils';
import { formatRating, formatWindow, townNames, workerName } from './format';

/** `offer` adds "Ofrecer turno" for the restaurant's open postings (T610). Omit it for a read-only card. */
export function WorkerCard({ worker, offer }: { worker: WorkerCardDto; offer?: { restaurantId: string; postings: OpenPostingOption[] } }) {
  const copy = esPR.owner.findStaff;
  const name = workerName(worker);
  const positions = worker.positions.map((code) => POSITION_LABELS[code] ?? code);
  const towns = townNames(worker.townCodes);
  const windows = worker.availability?.windows ?? null;

  return (
    <article className={cn('flex flex-col gap-3 rounded-lg border border-gray-200 bg-white p-4', interactiveCardClasses)}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar src={worker.photoUrl} name={name} />
          <h2 className="text-base font-semibold text-gray-900">{name}</h2>
        </div>
        {worker.phoneVerified ? (
          <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-800">{copy.phoneVerified}</span>
        ) : null}
      </header>

      <p className="text-sm text-gray-700">
        <span className="font-medium">{copy.ratingLabel}: </span>
        {worker.ratingAvg === null ? copy.ratingNone : `${formatRating(worker.ratingAvg)} (${worker.ratingCount})`}
      </p>

      <div className="flex flex-col gap-1 text-sm text-gray-700">
        <p>
          <span className="font-medium">{copy.positionsLabel}: </span>
          {positions.join(', ')}
        </p>
        <p>
          <span className="font-medium">{copy.townsLabel}: </span>
          {towns.join(', ')}
        </p>
        <CuisineChips cuisineTypes={worker.cuisineTypes} />
      </div>

      {windows && windows.length > 0 ? (
        <section aria-label={copy.availabilityLabel} className="flex flex-col gap-1 text-sm text-gray-700">
          <h3 className="font-medium">{copy.availabilityLabel}</h3>
          <ul className="flex flex-col gap-0.5">
            {windows.map((w) => (
              <li key={`${w.startAt}-${w.endAt}`}>{formatWindow(w.startAt, w.endAt)}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <div>
        <ViewDetailsButton id={worker.userId} name={name} />
      </div>

      {offer ? <OfferWorkerControl restaurantId={offer.restaurantId} workerUserId={worker.userId} postings={offer.postings} /> : null}
    </article>
  );
}
