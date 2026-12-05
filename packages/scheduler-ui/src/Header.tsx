// Header row: the "Empleado" cell, then one column per day with its host total and an hour ruler
// (every 2 clock hours of the day window, in the restaurant zone). Columns match the body rows' day split.
import { ES_PR } from './strings';
import { formatClock, localInstant, type ViewDay } from './time';

/** Ruler tick spacing in clock hours. */
export const RULER_STEP_HOURS = 2;

/** Weekday short name (es-PR) for a YYYY-MM-DD date. Calendar-only, so it never depends on the browser zone. */
export function weekdayLabel(date: string): string {
  return ES_PR.weekdays[(new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7]!;
}

export interface HeaderProps {
  days: readonly ViewDay[];
  timezone: string;
  dayStartHour: number;
  dayEndHour: number;
  dayTotals?: Record<string, string>;
}

export function Header({ days, timezone, dayStartHour, dayEndHour, dayTotals }: HeaderProps) {
  return (
    <div role="row" className="msu-row msu-header" style={{ gridTemplateColumns: `var(--msu-name, 12rem) repeat(${days.length}, minmax(0, 1fr))` }}>
      <div role="columnheader" className="msu-rowheader">
        {ES_PR.resource}
      </div>
      {days.map((day) => {
        const span = day.end - day.start;
        const total = dayTotals?.[day.date];
        const ticks: { hour: number; left: number; text: string }[] = [];
        for (let hour = dayStartHour; hour < dayEndHour; hour++) {
          if (hour % RULER_STEP_HOURS !== 0) continue;
          const at = localInstant(day.date, hour, timezone);
          ticks.push({ hour, left: ((at - day.start) / span) * 100, text: formatClock(at, timezone) });
        }
        return (
          <div role="columnheader" key={day.date} className="msu-day">
            <span>{`${weekdayLabel(day.date)} ${day.date.slice(8)}`}</span>
            {total ? <span className="msu-total">{total}</span> : null}
            <div className="msu-ruler" aria-hidden="true">
              {ticks.map((t) => (
                <span key={t.hour} className="msu-tick" style={{ left: `${t.left}%` }}>
                  {t.text}
                </span>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
