import Link from 'next/link';
import { notFound } from 'next/navigation';
import { esPR } from '@mesero/ui/i18n';
import { ScheduleBoard } from 'components/schedule/board/ScheduleBoard';
import { scheduleErrorMessage } from 'components/schedule/gaps/errors';
import { currentWeekStart, localDayKey, parseWeekParam, weekBounds } from 'components/schedule/gaps/zone';
import { requireUser } from 'lib/session';
import { AuthzError, requireMembership } from 'server/authz';
import { restaurantContext, ServiceError, ServiceUnavailableError, workforce } from 'server/clients';
import { loadWeekAvailability } from 'server/schedule/week-availability';
import { loadStaffProfiles } from 'server/schedule/staff-profiles';
import { loadWeekShifts } from 'server/schedule/week-shifts';

export const metadata = { title: esPR.owner.schedule.boardTitle };

type SchedulePageProps = {
  params: Promise<{ restaurantId: string }>;
  searchParams: Promise<{ week?: string | string[] }>;
};

export default async function OwnerSchedulePage({ params, searchParams }: SchedulePageProps) {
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
  const copy = esPR.owner.schedule;
  const positionsHref = `/restaurants/${restaurantId}/positions`;

  try {
    const [shifts, staff, positions] = await Promise.all([
      loadWeekShifts(ctx, restaurantId, from, to),
      workforce().listStaff(ctx, { restaurantId }),
      workforce().listPositions(ctx, { restaurantId }),
    ]);
    // Advisory (T1600, T1601): never fails the page; a part it cannot read is left out (the board says so for availability).
    const [availability, profiles] = await Promise.all([
      loadWeekAvailability(ctx, restaurantId, staff.items, from, to),
      loadStaffProfiles(ctx, restaurantId, staff.items),
    ]);
    return (
      <section className="flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h1 className="font-display text-3xl font-bold text-ink">{copy.boardTitle}</h1>
          <p className="text-muted-foreground">{copy.boardSubtitle}</p>
        </header>
        <nav aria-label={copy.boardTitle} className="flex flex-wrap gap-4 text-sm">
          <Link href={`/schedule/${restaurantId}/gaps?week=${weekStart}`} className="text-ink underline">
            {copy.gapsTab}
          </Link>
          <Link href={`/schedule/${restaurantId}/hours?week=${weekStart}`} className="text-ink underline">
            {copy.hoursTab}
          </Link>
          <Link href={`/find-staff/${restaurantId}`} className="text-ink underline">
            {esPR.owner.findStaff.navLink}
          </Link>
          <Link href={`/schedule/${restaurantId}/requests`} className="text-ink underline">
            {esPR.requests.owner.navLink}
          </Link>
        </nav>
        {positions.items.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-border bg-card px-4 py-3 text-sm text-ink">
            <p>{copy.noPositionsBanner}</p>
            <Link href={positionsHref} className="font-medium underline">
              {copy.createPositions}
            </Link>
          </div>
        ) : null}
        <ScheduleBoard
          key={weekStart}
          restaurantId={restaurantId}
          weekStart={weekStart}
          initialShifts={shifts}
          staff={staff.items}
          availability={availability}
          profiles={profiles}
          gigHref={`/fill-gaps/${restaurantId}`}
          positions={positions.items}
          positionsHref={positionsHref}
          today={localDayKey(new Date())}
          basePath={`/schedule/${restaurantId}`}
        />
      </section>
    );
  } catch (error) {
    if (error instanceof ServiceError) return <ScheduleFailure message={scheduleErrorMessage(error.code)} />;
    if (error instanceof ServiceUnavailableError) return <ScheduleFailure message={scheduleErrorMessage(null)} />;
    throw error;
  }
}

function ScheduleFailure({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-control border border-destructive bg-status-cancelled px-4 py-3 text-sm text-status-cancelled-foreground">
      {message}
    </p>
  );
}
