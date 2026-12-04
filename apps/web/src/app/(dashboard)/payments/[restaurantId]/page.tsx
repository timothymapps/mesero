import { notFound } from 'next/navigation';
import type { AutoPaySettingDto, ChargesDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { AutoPayCard } from 'components/payments/AutoPayCard';
import { CardForm } from 'components/payments/CardForm';
import { ConfirmHoursForm } from 'components/payments/ConfirmHoursForm';
import { autoPayWorkerRows, type AutoPayWorkerRow } from 'components/payments/autoPayWorkers';
import { formatMinutes } from 'components/payments/format';
import { formatDay, formatMoney } from 'components/gigs/format';
import { requireUser } from 'lib/session';
import { AuthzError, requireMembership } from '../../../../server/authz';
import { payments, restaurantContext, ServiceError, ServiceUnavailableError } from '../../../../server/clients';

export const metadata = { title: esPR.payments.title };

type PaymentsPageProps = { params: Promise<{ restaurantId: string }> };

type Charge = ChargesDto['items'][number];

export default async function RestaurantPaymentsPage({ params }: PaymentsPageProps) {
  const { restaurantId } = await params;
  const user = await requireUser();

  let membership: Awaited<ReturnType<typeof requireMembership>>['membership'];
  try {
    ({ membership } = await requireMembership(restaurantId, ['OWNER', 'MANAGER']));
  } catch (error) {
    if (error instanceof AuthzError) notFound();
    throw error;
  }

  const copy = esPR.payments;
  const ctx = restaurantContext({ userId: user.id, restaurantId, role: membership.role });
  // Pago automático is the owner's: managers never see the card, so its setting and worker list are not read for them.
  const isOwner = membership.role === 'OWNER';
  let charges: ChargesDto | null = null;
  let method: { brand: string; last4: string } | null = null;
  let autoPay: AutoPaySettingDto | null = null;
  let autoPayWorkers: AutoPayWorkerRow[] = [];
  let loadFailed = false;
  try {
    const [loadedCharges, loadedMethod] = await Promise.all([payments().charges(ctx, restaurantId), payments().paymentMethod(ctx)]);
    charges = loadedCharges;
    method = loadedMethod;
    if (isOwner) {
      // The card is optional: if its setting or worker list cannot be read, hide the card and keep the page.
      try {
        autoPay = await payments().autoPay(ctx, restaurantId);
        autoPayWorkers = await autoPayWorkerRows(ctx, loadedCharges.items);
      } catch {
        autoPay = null;
        autoPayWorkers = [];
      }
    }
  } catch (error) {
    if (!(error instanceof ServiceError) && !(error instanceof ServiceUnavailableError)) throw error;
    loadFailed = true;
  }

  const items = charges?.items ?? [];
  const feeEnabled = charges?.feeEnabled === true;
  const toConfirm = items.filter(isConfirmable);
  const others = items.filter((i) => !isConfirmable(i));

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{copy.title}</h1>
        <p className="text-sm text-gray-600">{copy.subtitle}</p>
      </header>

      {loadFailed ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {copy.unavailable}
        </p>
      ) : null}

      {!loadFailed ? (
        <>
          <section aria-labelledby="method-title" className="flex flex-col gap-3 rounded-md border border-gray-200 bg-white p-4">
            <h2 id="method-title" className="text-base font-semibold text-gray-900">
              {copy.method.title}
            </h2>
            <p className="text-sm text-gray-800">{method ? `${method.brand} •••• ${method.last4}` : copy.method.none}</p>
            <CardForm restaurantId={restaurantId} hasCard={method !== null} />
          </section>

          {isOwner && autoPay ? <AutoPayCard restaurantId={restaurantId} setting={autoPay} workers={autoPayWorkers} /> : null}

          <section aria-labelledby="confirm-title" className="flex flex-col gap-3">
            <h2 id="confirm-title" className="text-base font-semibold text-gray-900">
              {copy.confirm.title}
            </h2>
            {toConfirm.length === 0 ? <p className="text-sm text-gray-600">{copy.confirm.empty}</p> : null}
            <ul className="grid gap-3">
              {toConfirm.map((item) => (
                <li key={item.matchId}>
                  <ConfirmHoursForm
                    restaurantId={restaurantId}
                    matchId={item.matchId}
                    shiftEndAt={item.shiftEndAt}
                    hourlyRateCents={item.hourlyRateCents}
                    proposedMinutes={item.proposedMinutes ?? item.scheduledMinutes}
                    autoConfirmAt={item.autoConfirmAt}
                  />
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="charges-title" className="flex flex-col gap-3">
            <h2 id="charges-title" className="text-base font-semibold text-gray-900">
              {copy.charges.title}
            </h2>
            {others.length === 0 ? <p className="text-sm text-gray-600">{copy.charges.empty}</p> : null}
            {others.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
                <table className="min-w-full divide-y divide-gray-200 text-sm">
                  <thead className="bg-gray-50 text-left text-gray-700">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-medium">{copy.charges.shift}</th>
                      <th scope="col" className="px-3 py-2 font-medium">{copy.charges.hours}</th>
                      <th scope="col" className="px-3 py-2 font-medium">{copy.charges.pay}</th>
                      {feeEnabled ? (
                        <th scope="col" className="px-3 py-2 font-medium">{copy.charges.fee}</th>
                      ) : null}
                      <th scope="col" className="px-3 py-2 font-medium">{copy.charges.total}</th>
                      <th scope="col" className="px-3 py-2 font-medium">{copy.charges.status}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {others.map((item) => (
                      <ChargeRow key={item.matchId} item={item} feeEnabled={feeEnabled} />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
        </>
      ) : null}
    </section>
  );
}

/** Shifts whose hours still need the restaurant's confirmation: PENDING, never confirmed, not disputed. */
function isConfirmable(item: Charge): boolean {
  return item.status === 'PENDING' && item.confirmedAt === null && !item.disputed;
}

function ChargeRow({ item, feeEnabled }: { item: Charge; feeEnabled: boolean }) {
  const copy = esPR.payments.charges;
  const minutes = item.confirmedMinutes ?? item.proposedMinutes ?? item.scheduledMinutes;
  return (
    <tr>
      <td className="px-3 py-2 text-gray-900">{formatDay(item.shiftEndAt)}</td>
      <td className="px-3 py-2 text-gray-900">{formatMinutes(minutes)}</td>
      <td className="px-3 py-2 text-gray-900">{item.payCents === null ? copy.notConfirmed : formatMoney(item.payCents)}</td>
      {feeEnabled ? (
        <td className="px-3 py-2 text-gray-900">{item.feeCents === null ? copy.notConfirmed : formatMoney(item.feeCents)}</td>
      ) : null}
      <td className="px-3 py-2 text-gray-900">{item.totalChargeCents === null ? copy.notConfirmed : formatMoney(item.totalChargeCents)}</td>
      <td className="px-3 py-2">
        <span className="inline-flex rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-800">{esPR.payments.status[item.status]}</span>
        {item.autoPaid ? (
          <span className="ml-2 inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-800">{copy.autoPaid}</span>
        ) : null}
        {item.status === 'FAILED' ? <p className="mt-1 text-xs text-red-800">{esPR.payments.failedHelp}</p> : null}
      </td>
    </tr>
  );
}
