// "Solicitudes del personal" (T1505): the restaurant's pending time off and swaps with Aprobar / Rechazar. Owners and
// managers only (others get the uniform 404). The time off reason is shown here because the reader is one of the
// restaurant's owners or managers; approved days off then appear on the board (T1600).
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { esPR } from '@mesero/ui/i18n';
import { formatTimeOffDays } from 'components/requests/dates';
import { DecisionNotice, RequestButton } from 'components/requests/RequestForms';
import { requireUser } from 'lib/session';
import { AuthzError, requireMembership } from 'server/authz';
import { restaurantContext, ServiceError, ServiceUnavailableError } from 'server/clients';
import { loadPendingRequests } from 'server/requests/load';

const O = esPR.requests.owner;

export const metadata = { title: O.title };

type RequestsPageProps = { params: Promise<{ restaurantId: string }> };

export default async function StaffRequestsPage({ params }: RequestsPageProps) {
  const { restaurantId } = await params;
  const user = await requireUser();
  let membership: Awaited<ReturnType<typeof requireMembership>>['membership'];
  try {
    ({ membership } = await requireMembership(restaurantId, ['OWNER', 'MANAGER']));
  } catch (error) {
    if (error instanceof AuthzError) notFound();
    throw error;
  }
  const ctx = restaurantContext({ userId: user.id, restaurantId, role: membership.role });

  let data: Awaited<ReturnType<typeof loadPendingRequests>> | null = null;
  try {
    data = await loadPendingRequests(ctx, restaurantId);
  } catch (error) {
    if (!(error instanceof ServiceError) && !(error instanceof ServiceUnavailableError)) throw error;
  }

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-bold text-ink">{O.title}</h1>
        <p className="text-muted-foreground">{O.subtitle}</p>
        <Link href={`/schedule/${restaurantId}`} className="text-sm text-ink underline">
          {esPR.gigFromShift.backToSchedule}
        </Link>
      </header>
      {data === null ? (
        <p role="alert" className="rounded-control border border-destructive bg-status-cancelled px-4 py-3 text-sm text-status-cancelled-foreground">
          {esPR.requests.errors.unavailable}
        </p>
      ) : (
        <DecisionNotice>
          <section aria-labelledby="pending-time-off" className="flex flex-col gap-2">
            <h2 id="pending-time-off" className="text-base font-semibold text-ink">
              {O.timeOffTitle}
            </h2>
            {data.timeOff.length === 0 ? (
              <p className="text-sm text-muted-foreground">{O.noTimeOff}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {data.timeOff.map(({ request, name }) => {
                  const days = formatTimeOffDays(request.startAt, request.endAt);
                  return (
                    <li key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-border bg-card px-4 py-3 text-sm">
                      <div className="flex flex-col">
                        <span className="font-semibold text-ink">{name}</span>
                        <span>{days}</span>
                        <span className="text-muted-foreground">
                          {O.reason}: {request.reason ?? O.noReason}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <RequestButton kind="decideTimeOff" restaurantId={restaurantId} id={request.id} decision="APPROVED" label={O.approve} accessibleLabel={`${O.approve}: ${name}, ${days}`} variant="default" />
                        <RequestButton kind="decideTimeOff" restaurantId={restaurantId} id={request.id} decision="DENIED" label={O.deny} accessibleLabel={`${O.deny}: ${name}, ${days}`} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <section aria-labelledby="pending-swaps" className="flex flex-col gap-2">
            <h2 id="pending-swaps" className="text-base font-semibold text-ink">
              {O.swapsTitle}
            </h2>
            {data.swaps.length === 0 ? (
              <p className="text-sm text-muted-foreground">{O.noSwaps}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {data.swaps.map((row) => {
                  const line = O.swapLine(row.fromName, row.toName);
                  return (
                    <li key={row.swap.id} className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-border bg-card px-4 py-3 text-sm">
                      <div className="flex flex-col">
                        <span className="font-semibold text-ink">{line}</span>
                        <span>{row.shiftLabel}</span>
                      </div>
                      <div className="flex gap-2">
                        <RequestButton kind="decideSwap" restaurantId={restaurantId} id={row.swap.id} decision="APPROVED" label={O.approve} accessibleLabel={`${O.approve}: ${line}`} variant="default" />
                        <RequestButton kind="decideSwap" restaurantId={restaurantId} id={row.swap.id} decision="DENIED" label={O.deny} accessibleLabel={`${O.deny}: ${line}`} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </DecisionNotice>
      )}
    </section>
  );
}
