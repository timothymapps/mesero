import { esPR } from '@mesero/ui/i18n';
import { formatMoney, formatWindow } from 'components/gigs/format';
import { WorkerOfferCard } from 'components/offers/OfferCards';
import { HowToGetThere } from 'components/location/HowToGetThere';
import { requireUser } from 'lib/session';
import { marketplace, ServiceError, ServiceUnavailableError, workerContext } from 'server/clients';
import type { MatchDto, OfferDto } from '@mesero/contracts';
import { revealLocation, type RestaurantLocation } from '../../../server/authz';

export const metadata = { title: esPR.offers.worker.title };

export default async function WorkerApplicationsPage() {
  const user = await requireUser();
  const ctx = workerContext(user.id);
  const copy = esPR.offers.worker;

  let offers: OfferDto[] = [];
  let matches: MatchDto[] = [];
  let loadFailed = false;
  try {
    [offers, matches] = await Promise.all([
      marketplace().listOffers(ctx, { role: 'worker' }),
      marketplace().listMatches(ctx, { role: 'worker', status: 'CONFIRMED' }),
    ]);
  } catch (error) {
    if (!(error instanceof ServiceError) && !(error instanceof ServiceUnavailableError)) throw error;
    loadFailed = true;
  }

  // "Cómo llegar" (T1500): one revealLocation per restaurant with a confirmed booking. It decides from Core's own
  // records (the BOOKING grant and its window), not from this list, and returns null for anyone else.
  const locations = new Map<string, RestaurantLocation | null>();
  for (const restaurantId of new Set(matches.map((m) => m.restaurantId))) {
    locations.set(restaurantId, await revealLocation(restaurantId));
  }

  const incoming = offers.filter((o) => o.kind === 'OFFER');
  const applications = offers.filter((o) => o.kind === 'APPLICATION');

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

      <section aria-labelledby="offers-title" className="flex flex-col gap-3">
        <h2 id="offers-title" className="text-base font-semibold text-gray-900">
          {copy.offersTitle}
        </h2>
        {incoming.length === 0 && !loadFailed ? <p className="text-sm text-gray-600">{copy.offersEmpty}</p> : null}
        <ul className="grid gap-3">
          {incoming.map((offer) => (
            <li key={offer.id}>
              <WorkerOfferCard offer={offer} />
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="applications-title" className="flex flex-col gap-3">
        <h2 id="applications-title" className="text-base font-semibold text-gray-900">
          {copy.applicationsTitle}
        </h2>
        {applications.length === 0 && !loadFailed ? <p className="text-sm text-gray-600">{copy.applicationsEmpty}</p> : null}
        <ul className="grid gap-3">
          {applications.map((offer) => (
            <li key={offer.id}>
              <WorkerOfferCard offer={offer} />
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="matches-title" className="flex flex-col gap-3">
        <h2 id="matches-title" className="text-base font-semibold text-gray-900">
          {copy.matchesTitle}
        </h2>
        {matches.length === 0 && !loadFailed ? <p className="text-sm text-gray-600">{copy.matchesEmpty}</p> : null}
        <ul className="grid gap-3">
          {matches.map((m) => (
            <li key={m.id} className="flex flex-col gap-1 rounded-lg border border-gray-200 bg-white p-4">
              <p className="text-sm font-semibold text-gray-900">{formatWindow(m.startAt, m.endAt)}</p>
              <p className="text-sm text-gray-800">{`${formatMoney(m.hourlyRateCents)}${esPR.gigs.perHour}`}</p>
              <MatchLocation location={locations.get(m.restaurantId) ?? null} />
            </li>
          ))}
        </ul>
      </section>
    </section>
  );
}

function MatchLocation({ location }: { location: RestaurantLocation | null }) {
  return location ? <HowToGetThere location={location} /> : null;
}
