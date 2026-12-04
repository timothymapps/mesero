import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ShiftDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { ScheduleBoard } from 'components/schedule/board/ScheduleBoard';
import { scheduleErrorMessage } from 'components/schedule/gaps/errors';
import { WeekNav } from 'components/schedule/gaps/WeekNav';
import { currentWeekStart, parseWeekParam, weekBounds } from 'components/schedule/gaps/zone';
import { requireUser } from 'lib/session';
import { AuthzError, requireMembership } from 'server/authz';
import { restaurantContext, ServiceError, ServiceUnavailableError, workforce } from 'server/clients';

export const metadata = { title: esPR.owner.schedule.boardTitle };

// 100 per page, 10 pages at most: a week of shifts for one restaurant never needs more.
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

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
    return (
      <section className="flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold text-gray-900">{copy.boardTitle}</h1>
        </header>
        <WeekNav
          basePath={`/schedule/${restaurantId}`}
          weekStart={weekStart}
          currentWeekStart={thisWeek}
          switchTo={{ href: `/schedule/${restaurantId}/gaps`, label: copy.gapsTab }}
        />
        <nav aria-label={copy.boardTitle} className="flex flex-wrap gap-4 text-sm">
          <Link href={`/schedule/${restaurantId}/gaps?week=${weekStart}`} className="text-gray-900 underline">
            {copy.gapsTab}
          </Link>
          <Link href={`/schedule/${restaurantId}/hours?week=${weekStart}`} className="text-gray-900 underline">
            {copy.hoursTab}
          </Link>
          <Link href={`/find-staff/${restaurantId}`} className="text-gray-900 underline">
            {esPR.owner.findStaff.navLink}
          </Link>
        </nav>
        {positions.items.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-gray-300 bg-gray-50 px-4 py-3 text-sm text-gray-900">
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
          positions={positions.items}
          positionsHref={positionsHref}
        />
      </section>
    );
  } catch (error) {
    if (error instanceof ServiceError) return <ScheduleFailure message={scheduleErrorMessage(error.code)} />;
    if (error instanceof ServiceUnavailableError) return <ScheduleFailure message={scheduleErrorMessage(null)} />;
    throw error;
  }
}

async function loadWeekShifts(
  ctx: ReturnType<typeof restaurantContext>,
  restaurantId: string,
  from: string,
  to: string,
): Promise<ShiftDto[]> {
  const items: ShiftDto[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await workforce().listShifts(ctx, { restaurantId, from, to, limit: PAGE_SIZE, cursor });
    items.push(...page.items);
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return items;
}

function ScheduleFailure({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      {message}
    </p>
  );
}
