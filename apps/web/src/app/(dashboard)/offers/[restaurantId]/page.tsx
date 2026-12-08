import { notFound } from 'next/navigation';
import { POSITION_LABELS, type OfferDto, type PostingDto, type ShiftDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { DetailsBrowser } from 'components/common/DetailsBrowser';
import { TipBadge } from 'components/gigs/TipBadge';
import { formatMoney, formatWindow } from 'components/gigs/format';
import { PostingCancelButton } from 'components/offers/PostingCancelButton';
import { PostingForm } from 'components/offers/PostingForm';
import { PostShiftAsGigForm } from 'components/offers/PostShiftAsGigForm';
import { canPostAsGig, centsToDollarInput, suggestedRateCents } from 'components/schedule/gig/post-as-gig';
import { offerDetailEntry } from 'components/offers/details';
import { isBookedApplication, RestaurantOfferCard, type PostingFacts } from 'components/offers/OfferCards';
import { requireUser } from 'lib/session';
import { AuthzError, requireMembership, workersWithLiveGrant } from 'server/authz';
import { marketplace, restaurantContext, ServiceError, ServiceUnavailableError, workforce } from 'server/clients';

export const metadata = { title: esPR.offers.owner.title };

type OffersPageProps = {
  params: Promise<{ restaurantId: string }>;
  /** `shift` (T1505): an open schedule shift to post as a gig ("Publicar como gig"). `posted` (T1817): the gig was just published. */
  searchParams?: Promise<{ shift?: string | string[]; posted?: string | string[] }>;
};

export default async function RestaurantOffersPage({ params, searchParams }: OffersPageProps) {
  const { restaurantId } = await params;
  const sp = (await searchParams) ?? {};
  const shiftParam = Array.isArray(sp.shift) ? sp.shift[0] : sp.shift;
  const justPosted = Boolean(sp.posted);
  const user = await requireUser();

  let membership: Awaited<ReturnType<typeof requireMembership>>['membership'];
  try {
    ({ membership } = await requireMembership(restaurantId, ['OWNER', 'MANAGER']));
  } catch (error) {
    if (error instanceof AuthzError) notFound();
    throw error;
  }

  const copy = esPR.offers.owner;
  const ctx = restaurantContext({ userId: user.id, restaurantId, role: membership.role });
  let postings: PostingDto[] = [];
  let offers: OfferDto[] = [];
  let loadFailed = false;
  try {
    [postings, offers] = await Promise.all([marketplace().listPostings(ctx, { restaurantId }), marketplace().listOffers(ctx, { role: 'restaurant' })]);
  } catch (error) {
    if (!(error instanceof ServiceError) && !(error instanceof ServiceUnavailableError)) throw error;
    loadFailed = true;
  }

  // "Publicar como gig" (T1505): Workforce answers another restaurant's shift with 404, so a shift id from the URL is
  // only ever shown when it belongs to this restaurant (the token's tenant).
  let shiftToPost: ShiftDto | null = null;
  let shiftNotice: string | null = null;
  if (shiftParam) {
    try {
      const shift = await workforce().getShift(ctx, shiftParam);
      if (shift.restaurantId !== restaurantId) shiftNotice = esPR.gigFromShift.notFound;
      else if (canPostAsGig(shift)) shiftToPost = shift;
      else shiftNotice = esPR.gigFromShift.notPostable;
    } catch (error) {
      if (error instanceof ServiceError) shiftNotice = esPR.gigFromShift.notFound;
      else if (error instanceof ServiceUnavailableError) shiftNotice = esPR.offers.errors.unavailable;
      else throw error;
    }
  }
  const suggestedRate = shiftToPost ? suggestedRateCents(postings, shiftToPost.positionCode) : null;

  const postingById = new Map(postings.map((p) => [p.id, p]));
  const factsOf = (offer: OfferDto): PostingFacts | undefined => {
    const posting = postingById.get(offer.postingId);
    return posting ? { positionCode: posting.positionCode, startAt: posting.startAt, endAt: posting.endAt } : undefined;
  };
  // T1302: one boolean-only lookup for the booked workers; the helper returns nothing unless the viewer is the owner.
  const liveGrantWorkers = await workersWithLiveGrant(
    restaurantId,
    offers.filter(isBookedApplication).map((o) => o.workerUserId),
  );

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{copy.title}</h1>
        <p className="text-sm text-gray-600">{copy.subtitle}</p>
      </header>

      {loadFailed ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {esPR.offers.errors.unavailable}
        </p>
      ) : null}

      {justPosted ? (
        <p role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {esPR.gigFromShift.postedNote}
        </p>
      ) : null}
      {shiftNotice ? (
        <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {shiftNotice}
        </p>
      ) : null}
      {shiftToPost ? (
        <PostShiftAsGigForm
          restaurantId={restaurantId}
          shiftId={shiftToPost.id}
          positionLabel={POSITION_LABELS[shiftToPost.positionCode]}
          windowLabel={formatWindow(shiftToPost.startAt, shiftToPost.endAt)}
          defaultRate={suggestedRate === null ? '' : centsToDollarInput(suggestedRate)}
          rateHint={
            suggestedRate === null
              ? esPR.gigFromShift.rateEmpty
              : esPR.gigFromShift.rateSuggested(`${formatMoney(suggestedRate)}`)
          }
        />
      ) : null}

      <PostingForm restaurantId={restaurantId} />

      <section aria-labelledby="postings-title" className="flex flex-col gap-3">
        <h2 id="postings-title" className="text-base font-semibold text-gray-900">
          {copy.postingsTitle}
        </h2>
        {postings.length === 0 && !loadFailed ? <p className="text-sm text-gray-600">{copy.postingsEmpty}</p> : null}
        <ul className="grid gap-3">
          {postings.map((p) => (
            <li key={p.id} className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-white p-4">
              <p className="text-sm font-semibold text-gray-900">{POSITION_LABELS[p.positionCode]}</p>
              <p className="text-sm text-gray-800">{formatWindow(p.startAt, p.endAt)}</p>
              <p className="text-sm text-gray-900">{`${formatMoney(p.hourlyRateCents)}${esPR.gigs.perHour}`}</p>
              <div>
                <TipBadge policy={p.tipPolicy} />
              </div>
              <p className="text-sm text-gray-700">{esPR.offers.postingStatus[p.status]}</p>
              {p.status === 'OPEN' ? <PostingCancelButton restaurantId={restaurantId} postingId={p.id} /> : null}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="requests-title" className="flex flex-col gap-3">
        <h2 id="requests-title" className="text-base font-semibold text-gray-900">
          {copy.requestsTitle}
        </h2>
        {offers.length === 0 && !loadFailed ? <p className="text-sm text-gray-600">{copy.requestsEmpty}</p> : null}
        {/* T1702: "Ver detalles" moves through the applicants of the same posting. */}
        <DetailsBrowser entries={offers.map((offer) => offerDetailEntry(offer, restaurantId, factsOf(offer)))}>
          <ul className="grid gap-3">
            {offers.map((offer) => (
              <li key={offer.id}>
                <RestaurantOfferCard
                  offer={offer}
                  restaurantId={restaurantId}
                  hasLiveGrant={liveGrantWorkers.has(offer.workerUserId)}
                  posting={factsOf(offer)}
                />
              </li>
            ))}
          </ul>
        </DetailsBrowser>
      </section>
    </section>
  );
}
