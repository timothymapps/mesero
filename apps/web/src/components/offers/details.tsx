// "Ver detalles" entries for the applicant and offer cards on /offers/<restaurantId> (T1702). Items are grouped by
// posting, so Anterior / Siguiente go through the applicants of the same posting. The decision stays the existing
// OfferResponseButtons (Aceptar / Rechazar), only where the card itself shows it. No phone: the reveal button stays
// on the card, outside the sheet.
import { POSITION_LABELS, type OfferDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import type { DetailEntry } from 'components/common/DetailsBrowser';
import { PhotoCarousel } from 'components/common/PhotoCarousel';
import { WorkerDetails } from 'components/common/ProfileDetails';
import { workerName } from 'components/find-staff/format';
import { TipBadge } from 'components/gigs/TipBadge';
import { formatMoney, formatWindow } from 'components/gigs/format';
import type { PostingFacts } from './OfferCards';
import { OfferResponseButtons } from './OfferResponseButtons';
import { assignFailureMessage, offerStatusLabel } from './messages';

const T = esPR.offers;

function OfferFacts({ offer, posting }: { offer: OfferDto; posting?: PostingFacts }) {
  return (
    <section className="flex flex-col gap-1 rounded-control bg-muted p-3 text-sm text-foreground">
      <h3 className="font-semibold">{T.kind[offer.kind]}</h3>
      <p>{posting ? `${POSITION_LABELS[posting.positionCode]} · ${formatWindow(posting.startAt, posting.endAt)}` : T.owner.offerPosting}</p>
      <p className="font-semibold">{`${formatMoney(offer.hourlyRateCents)}${esPR.gigs.perHour}`}</p>
      <div>
        <TipBadge policy={offer.tipPolicy} />
      </div>
      <p>{assignFailureMessage(offer.match, 'owner') ?? offerStatusLabel(offer)}</p>
    </section>
  );
}

export function offerDetailEntry(offer: OfferDto, restaurantId: string, posting?: PostingFacts): DetailEntry {
  const canAnswer = offer.kind === 'APPLICATION' && offer.status === 'APPLIED';
  const facts = <OfferFacts offer={offer} posting={posting} />;
  const worker = offer.worker;
  const name = worker ? workerName(worker) : T.owner.worker;
  return {
    id: offer.id,
    title: name,
    group: offer.postingId,
    content: worker ? (
      <WorkerDetails
        name={name}
        photoUrl={worker.photoUrl}
        galleryUrls={worker.galleryUrls}
        ratingAvg={worker.ratingAvg}
        ratingCount={worker.ratingCount}
        positions={worker.positions}
        cuisineTypes={worker.cuisineTypes}
        bio={worker.bio}
        extra={facts}
      />
    ) : (
      // No public summary from Marketplace: what the card shows, nothing more.
      <div className="flex flex-col gap-4">
        <PhotoCarousel photos={[]} name={name} />
        <p className="text-2xl font-semibold text-foreground">{name}</p>
        {facts}
      </div>
    ),
    actions: canAnswer ? <OfferResponseButtons variant="owner" offerId={offer.id} restaurantId={restaurantId} /> : undefined,
  };
}
