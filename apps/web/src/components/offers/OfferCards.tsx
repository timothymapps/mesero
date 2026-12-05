// Offer and application cards (T610). Show the rate, the tip policy and the status. Never a phone, an email, an address,
// a message written by the other side, or a raw user id: OfferDto's workerUserId is used only as an action input.
import { POSITION_LABELS, type OfferDto, type PositionCode } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { WorkerIdentity } from 'components/common/WorkerIdentity';
import { TipBadge } from 'components/gigs/TipBadge';
import { formatDay, formatMoney, formatTime, formatWindow } from 'components/gigs/format';
import { OfferResponseButtons } from './OfferResponseButtons';
import { assignFailureMessage } from './messages';

const T = esPR.offers;

/** The posting facts an offer card needs, looked up by the page from listPostings. */
export interface PostingFacts {
  positionCode: PositionCode;
  startAt: string;
  endAt: string;
}

/**
 * An OFFER or APPLICATION as the restaurant sees it: the worker's photo, name, rating and positions when Marketplace
 * sends the public summary, otherwise "Trabajador".
 */
export function RestaurantOfferCard({ offer, posting, restaurantId }: { offer: OfferDto; posting?: PostingFacts; restaurantId: string }) {
  const canAnswer = offer.kind === 'APPLICATION' && offer.status === 'APPLIED';
  return (
    <article className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-white p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        {offer.worker ? <WorkerIdentity worker={offer.worker} /> : <h3 className="text-base font-semibold text-gray-900">{T.owner.worker}</h3>}
        <span className="text-xs font-medium text-gray-600">{T.kind[offer.kind]}</span>
      </header>
      <p className="text-sm text-gray-800">
        {posting ? `${POSITION_LABELS[posting.positionCode]} · ${formatWindow(posting.startAt, posting.endAt)}` : T.owner.offerPosting}
      </p>
      <p className="text-sm font-semibold text-gray-900">{`${formatMoney(offer.hourlyRateCents)}${esPR.gigs.perHour}`}</p>
      <div>
        <TipBadge policy={offer.tipPolicy} />
      </div>
      <p className="text-sm text-gray-700">{assignFailureMessage(offer.match, 'owner') ?? T.offerStatus[offer.status]}</p>
      {canAnswer ? <OfferResponseButtons variant="owner" offerId={offer.id} restaurantId={restaurantId} /> : null}
    </article>
  );
}

/** An incoming OFFER or the worker's own APPLICATION. */
export function WorkerOfferCard({ offer }: { offer: OfferDto }) {
  const canAnswer = offer.kind === 'OFFER' && offer.status === 'OFFERED';
  const expires = `${formatDay(offer.expiresAt)}, ${formatTime(offer.expiresAt)}`;
  return (
    <article className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-white p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-gray-900">{offer.kind === 'OFFER' ? T.worker.offerTitle : T.kind.APPLICATION}</h3>
        <span className="text-xs font-medium text-gray-600">{assignFailureMessage(offer.match, 'worker') ?? T.offerStatus[offer.status]}</span>
      </header>
      <p className="text-sm font-semibold text-gray-900">{`${formatMoney(offer.hourlyRateCents)}${esPR.gigs.perHour}`}</p>
      <div>
        <TipBadge policy={offer.tipPolicy} />
      </div>
      <p className="text-sm text-gray-700">{T.worker.expires.replace('{when}', expires)}</p>
      {canAnswer ? <OfferResponseButtons variant="worker" offerId={offer.id} /> : null}
    </article>
  );
}
