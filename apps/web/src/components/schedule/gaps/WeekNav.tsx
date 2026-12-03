import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';
import { addDays, formatLongDate } from './zone';

type WeekNavProps = {
  /** Path of the current view, without the query string. */
  basePath: string;
  /** Monday of the selected week, 'YYYY-MM-DD'. */
  weekStart: string;
  /** The other view, linked with the same week. */
  switchTo: { href: string; label: string };
  currentWeekStart: string;
};

const copy = esPR.owner.schedule;

/** Previous / this / next week links, plus a link to the other schedule view for the same week. */
export function WeekNav({ basePath, weekStart, switchTo, currentWeekStart }: WeekNavProps) {
  const weekHref = (week: string) => `${basePath}?week=${week}`;
  const end = addDays(weekStart, 6);
  return (
    <nav aria-label="Semanas" className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Link href={weekHref(addDays(weekStart, -7))} className="text-gray-900 underline">
          {copy.prevWeek}
        </Link>
        <span className="font-medium text-gray-900">
          {copy.weekOf} {formatLongDate(weekStart)} – {formatLongDate(end)}
        </span>
        <Link href={weekHref(addDays(weekStart, 7))} className="text-gray-900 underline">
          {copy.nextWeek}
        </Link>
        {weekStart !== currentWeekStart ? (
          <Link href={basePath} className="text-gray-600 underline">
            {copy.thisWeek}
          </Link>
        ) : null}
      </div>
      <Link href={`${switchTo.href}?week=${weekStart}`} className="text-sm text-gray-900 underline">
        {switchTo.label}
      </Link>
    </nav>
  );
}
