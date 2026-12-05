// Dev-only stand-in for the owner schedule (T1307): the real ScheduleBoard inside the real app shell (sidebar from
// 1024 px), fed the crowded fixture week. No database or service calls while rendering; the toolbar actions would
// call Server Actions, so the layout checks (tests/e2e/schedule-layout.spec.ts) never click them.
import { notFound } from 'next/navigation';
import AppShell, { type NavGroup } from 'components/Layout/AppShell';
import { ScheduleBoard } from 'components/schedule/board/ScheduleBoard';
import { CROWDED, CROWDED_TODAY, CROWDED_WEEK_START } from '../crowded';
import { shouldHideDevPlayground } from '../guard';

const BASE_PATH = '/dev/scheduler/board';

const GROUPS: NavGroup[] = [
  {
    key: `restaurant:${CROWDED.restaurantId}`,
    kind: 'restaurant',
    label: 'La Placita (desarrollo)',
    restaurantId: CROWDED.restaurantId,
    items: [
      { href: BASE_PATH, label: 'Horario', icon: 'CalendarDays' },
      { href: '/dev/scheduler', label: 'Línea de tiempo', icon: 'Clock' },
    ],
  },
];

export default function DevScheduleBoardPage() {
  if (shouldHideDevPlayground(process.env.NODE_ENV)) notFound();
  return (
    <AppShell groups={GROUPS}>
      <section className="flex flex-col gap-6">
        <h1 className="font-display text-3xl font-bold text-ink">Horario semanal (solo desarrollo)</h1>
        <ScheduleBoard
          restaurantId={CROWDED.restaurantId}
          weekStart={CROWDED_WEEK_START}
          initialShifts={CROWDED.shifts}
          staff={CROWDED.staff}
          positions={CROWDED.positions}
          today={CROWDED_TODAY}
          basePath={BASE_PATH}
        />
      </section>
    </AppShell>
  );
}
