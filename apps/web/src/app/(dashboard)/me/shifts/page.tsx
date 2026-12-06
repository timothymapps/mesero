import { esPR } from '@mesero/ui/i18n';
import PageHeader from 'components/common/PageHeader';
import { listMyActiveRestaurants } from 'components/me/actions';
import { visibleMyShifts } from 'components/me/myShifts';
import { formatPrDateTime } from 'components/me/time';
import { POSITION_LABELS, SHIFT_STATUS_LABELS, type PositionCode, type ShiftStatus } from '@mesero/contracts';
import { requireUser } from 'lib/session';
import { restaurantContext, ServiceError, ServiceUnavailableError, workforce } from 'server/clients';
import { HowToGetThere } from 'components/location/HowToGetThere';
import { GigShiftList } from 'components/me/GigShiftList';
import { loadMyGigShifts, type GigShiftRow } from '../../../../server/me/gig-shifts';
import { revealLocation, type RestaurantLocation } from '../../../../server/authz';

type RestaurantRole = Parameters<typeof restaurantContext>[0]['role'];

export const metadata = { title: esPR.me.shifts.title };

const WINDOW_DAYS = 14;

type ShiftRow = { id: string; startAt: string; endAt: string; positionCode: PositionCode; status: ShiftStatus };
type RestaurantShifts = {
  restaurantId: string;
  name: string;
  shifts: ShiftRow[];
  failed: boolean;
  /** "Cómo llegar" (T1500): staff are active members, so revealLocation allows it; null when the restaurant has none. */
  location: RestaurantLocation | null;
};

export default async function MyShiftsPage() {
  const user = await requireUser();
  const restaurantsResult = await listMyActiveRestaurants();
  const restaurants = restaurantsResult.ok ? restaurantsResult.data : [];

  const now = new Date();
  const to = new Date(now.getTime() + WINDOW_DAYS * 24 * 60 * 60 * 1000);

  // Workforce's staffId is the Core membership id, so only the caller's own shifts are requested; the userId
  // check below is a second guard.
  const groups: RestaurantShifts[] = await Promise.all(
    restaurants.map(async (r): Promise<RestaurantShifts> => {
      const location = await revealLocation(r.restaurantId);
      try {
        const page = await workforce().listShifts(
          restaurantContext({ userId: user.id, restaurantId: r.restaurantId, role: r.role as RestaurantRole }),
          { restaurantId: r.restaurantId, staffId: r.membershipId, from: now.toISOString(), to: to.toISOString(), limit: 100 },
        );
        // Drafts are not shown until the week is published (T1504).
        const shifts = visibleMyShifts(page.items, user.id)
          .map((s) => ({ id: s.id, startAt: s.startAt, endAt: s.endAt, positionCode: s.positionCode, status: s.status }))
          .sort((a, b) => a.startAt.localeCompare(b.startAt));
        return { restaurantId: r.restaurantId, name: r.name, shifts, failed: false, location };
      } catch (e) {
        if (!(e instanceof ServiceError) && !(e instanceof ServiceUnavailableError)) throw e;
        return { restaurantId: r.restaurantId, name: r.name, shifts: [], failed: true, location };
      }
    }),
  );

  // Booked gigs (T1505), next to the membership shifts. A Marketplace failure only hides them behind a notice.
  let gigs: GigShiftRow[] = [];
  let gigsFailed = false;
  try {
    gigs = await loadMyGigShifts(user.id, now, WINDOW_DAYS);
  } catch (e) {
    if (!(e instanceof ServiceError) && !(e instanceof ServiceUnavailableError)) throw e;
    gigsFailed = true;
  }

  return (
    <section className="flex flex-col gap-6">
      <PageHeader title={esPR.me.shifts.title} subtitle={esPR.me.shifts.subtitle} />
      <GigShiftList gigs={gigs} failed={gigsFailed} />
      {restaurantsResult.ok && restaurants.length === 0 && gigs.length === 0 ? (
        <p className="text-sm text-gray-600">{esPR.me.shifts.noRestaurants}</p>
      ) : null}
      {groups.map((g) => (
        <div key={g.restaurantId} className="flex flex-col gap-2">
          <h2 className="text-base font-semibold text-gray-900">{g.name}</h2>
          {g.location ? <HowToGetThere location={g.location} /> : null}
          {g.failed ? (
            <p role="alert" className="text-sm text-red-700">{esPR.me.shifts.restaurantLoadError}</p>
          ) : g.shifts.length === 0 ? (
            <p className="text-sm text-gray-600">{esPR.me.shifts.empty}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {g.shifts.map((s) => (
                <li key={s.id} className="rounded-md border border-gray-200 bg-white px-4 py-3 text-sm">
                  <span className="font-medium text-gray-900">{formatPrDateTime(s.startAt)}</span>
                  <span className="text-gray-600"> – {formatPrDateTime(s.endAt)}</span>
                  <span className="ml-3 text-gray-700">{POSITION_LABELS[s.positionCode]}</span>
                  <span className="ml-3 text-gray-500">{SHIFT_STATUS_LABELS[s.status]}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </section>
  );
}
