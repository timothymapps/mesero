import { notFound } from 'next/navigation';
import { esPR } from '@mesero/ui/i18n';
import { GapsView } from 'components/schedule/gaps/GapsView';
import { groupOpenShifts, type GapShift } from 'components/schedule/gaps/group';
import { scheduleErrorMessage } from 'components/schedule/gaps/errors';
import { currentWeekStart, parseWeekParam, weekBounds } from 'components/schedule/gaps/zone';
import { requireUser } from 'lib/session';
import { AuthzError, requireMembership } from 'server/authz';
import { restaurantContext, ServiceError, ServiceUnavailableError, workforce } from 'server/clients';

export const metadata = { title: esPR.owner.schedule.gapsTitle };

// 100 per page, 10 pages at most: a week of open shifts for one restaurant never needs more.
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

type GapsPageProps = {
  params: Promise<{ restaurantId: string }>;
  searchParams: Promise<{ week?: string | string[] }>;
};

export default async function OpenGapsPage({ params, searchParams }: GapsPageProps) {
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
    const [shifts, positions] = await Promise.all([
      loadOpenShifts(ctx, restaurantId, from, to),
      workforce().listPositions(ctx, { restaurantId }),
    ]);
    const positionNames = Object.fromEntries(positions.items.map((p) => [p.id, p.name]));
    const days = groupOpenShifts(shifts, weekStart, positionNames);
    return (
      <GapsView restaurantId={restaurantId} weekStart={weekStart} currentWeekStart={thisWeek} days={days} />
    );
  } catch (error) {
    if (error instanceof ServiceError) return <ScheduleFailure message={scheduleErrorMessage(error.code)} />;
    if (error instanceof ServiceUnavailableError) return <ScheduleFailure message={scheduleErrorMessage(null)} />;
    throw error;
  }
}

async function loadOpenShifts(
  ctx: ReturnType<typeof restaurantContext>,
  restaurantId: string,
  from: string,
  to: string,
): Promise<GapShift[]> {
  const items: GapShift[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await workforce().listShifts(ctx, { restaurantId, from, to, open: true, limit: PAGE_SIZE, cursor });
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
