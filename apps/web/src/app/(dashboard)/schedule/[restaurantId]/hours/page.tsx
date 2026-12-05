import { notFound } from 'next/navigation';
import { esPR } from '@mesero/ui/i18n';
import { HoursView } from 'components/schedule/hours/HoursView';
import { buildHoursRows, namesFromShifts } from 'components/schedule/hours/rows';
import { scheduleErrorMessage } from 'components/schedule/gaps/errors';
import { currentWeekStart, parseWeekParam, weekBounds } from 'components/schedule/gaps/zone';
import { requireUser } from 'lib/session';
import { AuthzError, requireMembership } from 'server/authz';
import { restaurantContext, ServiceError, ServiceUnavailableError, workforce } from 'server/clients';
import { loadWeekShifts } from 'server/schedule/week-shifts';

export const metadata = { title: esPR.owner.schedule.hoursTitle };

type HoursPageProps = {
  params: Promise<{ restaurantId: string }>;
  searchParams: Promise<{ week?: string | string[] }>;
};

export default async function WeeklyHoursPage({ params, searchParams }: HoursPageProps) {
  const { restaurantId } = await params;
  const { week } = await searchParams;
  const user = await requireUser();

  let membership: Awaited<ReturnType<typeof requireMembership>>['membership'];
  try {
    ({ membership } = await requireMembership(restaurantId, ['OWNER', 'MANAGER']));
  } catch (error) {
    if (error instanceof AuthzError) notFound();
    throw error;
  }

  const thisWeek = currentWeekStart();
  const weekStart = parseWeekParam(typeof week === 'string' ? week : undefined) ?? thisWeek;
  const { from, to } = weekBounds(weekStart);
  const ctx = restaurantContext({ userId: user.id, restaurantId, role: membership.role });

  try {
    const [hours, staff, shifts] = await Promise.all([
      workforce().hours(ctx, { restaurantId, from, to }),
      workforce().listStaff(ctx, { restaurantId }),
      // Names of gig workers (T1300): they are not staff, so only their shifts carry their public card name.
      loadWeekShifts(ctx, restaurantId, from, to),
    ]);
    // The endpoint returns every week in the range; keep the selected one only.
    const thisWeekItems = hours.items.filter((item) => item.weekStart === weekStart);
    const names = [...staff.items, ...namesFromShifts(shifts, staff.items)];
    const rows = buildHoursRows(thisWeekItems, names, esPR.owner.schedule.unknownStaff);
    return <HoursView restaurantId={restaurantId} weekStart={weekStart} currentWeekStart={thisWeek} rows={rows} />;
  } catch (error) {
    if (error instanceof ServiceError) return <ScheduleFailure message={scheduleErrorMessage(error.code)} />;
    if (error instanceof ServiceUnavailableError) return <ScheduleFailure message={scheduleErrorMessage(null)} />;
    throw error;
  }
}

function ScheduleFailure({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      {message}
    </p>
  );
}
