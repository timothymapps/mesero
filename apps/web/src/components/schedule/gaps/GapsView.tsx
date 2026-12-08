import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';
import { formatDayLabel, formatTime } from './zone';
import type { GapDay } from './group';
import { WeekNav } from './WeekNav';

const copy = esPR.owner.schedule;

type GapsViewProps = {
  restaurantId: string;
  weekStart: string;
  currentWeekStart: string;
  days: readonly GapDay[];
};

/** Open shifts for one week, grouped by day. Holds no data access of its own. */
export function GapsView({ restaurantId, weekStart, currentWeekStart, days }: GapsViewProps) {
  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{copy.gapsTitle}</h1>
        <p className="text-sm text-gray-600">{copy.gapsSubtitle}</p>
        <Link href={`/fill-gaps/${restaurantId}`} className="text-sm text-ink underline">
          {esPR.nav.links.fillGaps}
        </Link>
      </header>
      <WeekNav
        basePath={`/schedule/${restaurantId}/gaps`}
        weekStart={weekStart}
        currentWeekStart={currentWeekStart}
        switchTo={{ href: `/schedule/${restaurantId}/hours`, label: copy.hoursTab }}
      />
      {days.length === 0 ? (
        <p className="text-sm text-gray-600">{copy.gapsEmpty}</p>
      ) : (
        <div className="flex flex-col gap-6">
          {days.map((day) => (
            <section key={day.date} aria-labelledby={`gaps-${day.date}`} className="flex flex-col gap-2">
              <h2 id={`gaps-${day.date}`} className="text-base font-semibold capitalize text-gray-900">
                {formatDayLabel(day.date)}
              </h2>
              <ul className="flex flex-col divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
                {day.items.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <span className="font-medium text-gray-900">
                      {formatTime(item.startAt)} – {formatTime(item.endAt)}
                    </span>
                    <span className="text-sm text-gray-600">
                      {item.positionName} <span className="text-gray-400">({item.positionCode})</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
