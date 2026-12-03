import { esPR } from '@mesero/ui/i18n';
import { formatMinutes, formatWeekStart } from './time';

/** Weekly scheduled total across all of the worker's restaurants. Calendar already sums them. */
export function HoursSummary({ weekStart, scheduledMinutes }: { weekStart: string; scheduledMinutes: number }) {
  return (
    <section className="flex flex-col gap-2">
      <p className="text-sm text-gray-600">
        {esPR.me.hours.weekStart} {formatWeekStart(weekStart)}
      </p>
      <p className="text-sm text-gray-700">{esPR.me.hours.total}</p>
      <p className="text-2xl font-semibold text-gray-900">{formatMinutes(scheduledMinutes)}</p>
    </section>
  );
}
