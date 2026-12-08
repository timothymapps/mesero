// Offer and application cards (T610). Show the rate, the tip policy and the status. Never a phone, an email, an address,
// a message written by the other side, or a raw user id: OfferDto's workerUserId is used only as an action input.
import { POSITION_LABELS, type OfferDto, type PositionCode } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { ViewDetailsButton } from 'components/common/DetailsBrowser';
import { WorkerIdentity } from 'components/common/WorkerIdentity';
import { workerName } from 'components/find-staff/format';
import { TipBadge } from 'components/gigs/TipBadge';
import { formatDay, formatMoney, formatTime, formatWindow } from 'components/gigs/format';
import { RevealPhoneButton } from 'components/team/RevealPhoneButton';
import { OfferResponseButtons } from './OfferResponseButtons';
import { assignFailureMessage, offerStatusLabel } from './messages';

const T = esPR.offers;

/** The posting facts an offer card needs, looked up by the page from listPostings. */
export interface PostingFacts {
  positionCode: PositionCode;
  startAt: string;
  endAt: string;
}

/** An accepted application whose match is booked (T1302): the worker has a shift with this restaurant. */
export function isBookedApplication(offer: OfferDto): boolean {
  return (
    offer.kind === 'APPLICATION' &&
    offer.status === 'ACCEPTED_BY_RESTAURANT' &&
    offer.match !== null &&
    (offer.match.status === 'CONFIRMED' || offer.match.status === 'COMPLETED' || offer.match.status === 'PAID')
  );
}

/**
 * An OFFER or APPLICATION as the restaurant sees it: the worker's photo, name, rating and positions when Marketplace
 * sends the public summary, otherwise "Trabajador".
 * `hasLiveGrant` comes from the page (owner only, boolean only, see server/authz workersWithLiveGrant). When true on a
 * booked application, the card shows RevealPhoneButton; the phone itself is only ever returned by revealPhoneAction.
 */
export function RestaurantOfferCard({
  offer,
  posting,
  restaurantId,
  hasLiveGrant = false,
}: {
  offer: OfferDto;
  posting?: PostingFacts;
  restaurantId: string;
  hasLiveGrant?: boolean;
}) {
  const canAnswer = offer.kind === 'APPLICATION' && offer.status === 'APPLIED';
  const canRevealPhone = hasLiveGrant && isBookedApplication(offer);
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
      <p className="text-sm text-gray-700">{assignFailureMessage(offer.match, 'owner') ?? offerStatusLabel(offer)}</p>
      <div>
        <ViewDetailsButton id={offer.id} name={offer.worker ? workerName(offer.worker) : T.owner.worker} />
      </div>
      {canAnswer ? <OfferResponseButtons variant="owner" offerId={offer.id} restaurantId={restaurantId} /> : null}
      {canRevealPhone ? <RevealPhoneButton restaurantId={restaurantId} workerUserId={offer.workerUserId} /> : null}
    </article>
  );
}

/** An incoming OFFER or the worker's own APPLICATION. */
export function WorkerOfferCard({ offer }: { offer: OfferDto }) {
  const canAnswer = offer.kind === 'OFFER' && offer.status === 'OFFERED';
  const expires = `${formatDay(offer.expiresAt)}, ${formatTime(offer.expiresAt)}`;
  // The expiry only means something while the offer or application is still open (T1818).
  const pending = offer.status === 'OFFERED' || offer.status === 'APPLIED';
  return (
    <article className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-white p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-gray-900">{offer.kind === 'OFFER' ? T.worker.offerTitle : T.kind.APPLICATION}</h3>
        <span className="text-xs font-medium text-gray-600">{assignFailureMessage(offer.match, 'worker') ?? offerStatusLabel(offer)}</span>
      </header>
      <p className="text-sm font-semibold text-gray-900">{`${formatMoney(offer.hourlyRateCents)}${esPR.gigs.perHour}`}</p>
      <div>
        <TipBadge policy={offer.tipPolicy} />
      </div>
      {pending ? <p className="text-sm text-gray-700">{T.worker.expires.replace('{when}', expires)}</p> : null}
      {canAnswer ? <OfferResponseButtons variant="worker" offerId={offer.id} /> : null}
    </article>
  );
}
