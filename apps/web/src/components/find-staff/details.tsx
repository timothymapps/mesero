// "Ver detalles" entries for worker cards on the owner side (T1702): Buscar personal and Cubrir turnos. Public card
// fields only (WorkerCardDto: no phone, no surname); the photos are the ones Marketplace already lets this restaurant
// see. Decisions stay the existing control: "Ofrecer turno" (OfferWorkerControl) where the card has it.
import type { ReactNode } from 'react';
import type { WorkerCardDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import type { DetailEntry } from 'components/common/DetailsBrowser';
import { WorkerDetails } from 'components/common/ProfileDetails';
import { OfferWorkerControl, type OpenPostingOption } from 'components/offers/OfferWorkerControl';
import { townNames, workerName } from './format';

function Towns({ worker }: { worker: WorkerCardDto }) {
  const towns = townNames(worker.townCodes);
  if (towns.length === 0) return null;
  return (
    <p className="text-sm text-foreground">
      <span className="font-semibold">{`${esPR.owner.findStaff.townsLabel}: `}</span>
      {towns.join(', ')}
    </p>
  );
}

/** One worker card for the sheet. `extra` adds page facts (e.g. the reasons in Cubrir turnos). */
export function workerCardDetailEntry(
  worker: WorkerCardDto,
  opts: { offer?: { restaurantId: string; postings: OpenPostingOption[] }; extra?: ReactNode } = {},
): DetailEntry {
  const name = workerName(worker);
  return {
    id: worker.userId,
    title: name,
    content: (
      <WorkerDetails
        name={name}
        photoUrl={worker.photoUrl}
        galleryUrls={worker.galleryUrls}
        ratingAvg={worker.ratingAvg}
        ratingCount={worker.ratingCount}
        positions={worker.positions}
        cuisineTypes={worker.cuisineTypes}
        bio={worker.bio}
        extra={
          <>
            <Towns worker={worker} />
            {opts.extra}
          </>
        }
      />
    ),
    actions: opts.offer ? (
      <OfferWorkerControl restaurantId={opts.offer.restaurantId} workerUserId={worker.userId} postings={opts.offer.postings} />
    ) : undefined,
  };
}
