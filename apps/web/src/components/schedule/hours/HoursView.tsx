import { esPR } from '@mesero/ui/i18n';
import { WeekNav } from '../gaps/WeekNav';
import { formatHours } from './format';
import type { HoursRow } from './rows';

const copy = esPR.owner.schedule;

type HoursViewProps = {
  restaurantId: string;
  weekStart: string;
  currentWeekStart: string;
  rows: readonly HoursRow[];
};

/** Scheduled hours per staff member for one week. Holds no data access of its own. */
export function HoursView({ restaurantId, weekStart, currentWeekStart, rows }: HoursViewProps) {
  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{copy.hoursTitle}</h1>
        <p className="text-sm text-gray-600">{copy.hoursSubtitle}</p>
      </header>
      <WeekNav
        basePath={`/schedule/${restaurantId}/hours`}
        weekStart={weekStart}
        currentWeekStart={currentWeekStart}
        switchTo={{ href: `/schedule/${restaurantId}/gaps`, label: copy.gapsTab }}
      />
      {rows.length === 0 ? (
        <p className="text-sm text-gray-600">{copy.hoursEmpty}</p>
      ) : (
        <table className="w-full border-collapse overflow-hidden rounded-lg border border-gray-200 bg-white text-sm">
          <thead className="bg-gray-50 text-left text-gray-600">
            <tr>
              <th scope="col" className="px-4 py-2 font-medium">
                {copy.staffColumn}
              </th>
              <th scope="col" className="px-4 py-2 text-right font-medium">
                {copy.hoursColumn}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {rows.map((row) => (
              <tr key={row.staffId}>
                <td className="px-4 py-3 font-medium text-gray-900">{row.name}</td>
                <td className="px-4 py-3 text-right tabular-nums text-gray-900">{formatHours(row.minutes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
