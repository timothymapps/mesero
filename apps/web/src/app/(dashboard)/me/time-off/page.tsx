// "Días libres y cambios" (T1505): a staff member asks for days off, sees the status, withdraws a pending request, and
// offers one of their shifts to a colleague. One section per restaurant where they work (not where they own it: an
// owner decides, never asks). The reason is shown back only to the requester here (and to managers on their page).
import { esPR } from '@mesero/ui/i18n';
import PageHeader from 'components/common/PageHeader';
import { listMyActiveRestaurants } from 'components/me/actions';
import { todayInPr } from 'components/me/time';
import { formatTimeOffDays } from 'components/requests/dates';
import { RequestButton, SwapForm, TimeOffForm } from 'components/requests/RequestForms';
import { requireUser } from 'lib/session';
import { restaurantContext, ServiceError, ServiceUnavailableError } from 'server/clients';
import { loadMyRequests, type MyRequests } from 'server/requests/load';

type RestaurantRole = Parameters<typeof restaurantContext>[0]['role'];

const S = esPR.requests.staff;

export const metadata = { title: S.title };

export default async function MyTimeOffPage() {
  const user = await requireUser();
  const restaurantsResult = await listMyActiveRestaurants();
  const restaurants = (restaurantsResult.ok ? restaurantsResult.data : []).filter((r) => r.role !== 'OWNER');
  const today = todayInPr();

  const groups = await Promise.all(
    restaurants.map(async (r) => {
      try {
        const data = await loadMyRequests(
          restaurantContext({ userId: user.id, restaurantId: r.restaurantId, role: r.role as RestaurantRole }),
          r.restaurantId,
          r.membershipId,
        );
        return { ...r, data, failed: false as const };
      } catch (e) {
        if (!(e instanceof ServiceError) && !(e instanceof ServiceUnavailableError)) throw e;
        return { ...r, data: null, failed: true as const };
      }
    }),
  );

  return (
    <section className="flex flex-col gap-6">
      <PageHeader title={S.title} subtitle={S.subtitle} />
      {restaurants.length === 0 ? <p className="text-sm text-gray-600">{S.noRestaurants}</p> : null}
      {groups.map((g) => (
        <section key={g.restaurantId} aria-labelledby={`rq-${g.restaurantId}`} className="flex flex-col gap-4 rounded-panel border border-divider bg-surface p-4">
          <h2 id={`rq-${g.restaurantId}`} className="text-base font-semibold text-gray-900">
            {g.name}
          </h2>
          {g.failed || !g.data ? (
            <p role="alert" className="text-sm text-red-700">
              {S.loadError}
            </p>
          ) : (
            <RestaurantRequests restaurantId={g.restaurantId} data={g.data} today={today} />
          )}
        </section>
      ))}
    </section>
  );
}

function RestaurantRequests({ restaurantId, data, today }: { restaurantId: string; data: MyRequests; today: string }) {
  const status = esPR.requests.status;
  return (
    <>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-gray-900">{S.timeOffTitle}</h3>
        <TimeOffForm restaurantId={restaurantId} minDate={today} />
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-gray-900">{S.myRequests}</h3>
        {data.timeOff.length === 0 ? (
          <p className="text-sm text-gray-600">{S.noRequests}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {data.timeOff.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm">
                <span>
                  <span className="font-medium text-gray-900">{formatTimeOffDays(t.startAt, t.endAt)}</span>
                  <span className="ml-3 text-gray-600">{status[t.status]}</span>
                  {t.reason ? <span className="ml-3 text-gray-500">{t.reason}</span> : null}
                </span>
                {t.status === 'PENDING' ? (
                  <RequestButton kind="cancelTimeOff" restaurantId={restaurantId} id={t.id} label={S.cancel} />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-gray-900">{S.swapTitle}</h3>
        <SwapForm restaurantId={restaurantId} shifts={data.shifts} colleagues={data.colleagues} />
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-gray-900">{S.mySwaps}</h3>
        {data.swaps.length === 0 ? (
          <p className="text-sm text-gray-600">{S.noSwaps}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {data.swaps.map((row) => (
              <li key={row.swap.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm">
                <span>
                  <span className="font-medium text-gray-900">{row.shiftLabel}</span>
                  <span className="ml-3 text-gray-700">{row.direction === 'out' ? S.swapOut(row.otherName) : S.swapIn(row.otherName)}</span>
                  <span className="ml-3 text-gray-600">{status[row.swap.status]}</span>
                </span>
                {row.direction === 'out' && row.swap.status === 'PENDING' ? (
                  <RequestButton kind="cancelSwap" restaurantId={restaurantId} id={row.swap.id} label={S.cancelSwap} />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
