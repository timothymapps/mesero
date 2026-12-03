// Mobile agenda: one section per day of the view (restaurant zone), shifts sorted by start inside it.
// A shift belongs to the day its start falls in, so an overnight shift appears once. Read-only; tap selects.
import { useId, useMemo } from 'react';
import { weekdayLabel } from './Header';
import { conflictReasonOf } from './ShiftBlock';
import { AGENDA_STRINGS, ES_PR } from './strings';
import { formatClock, locate, viewDays, type ViewDay } from './time';
import type { SchedulerProps, SchedulerShift } from './types';

/**
 * Index of the view day a shift starts in. Inside a day window that is the window; in the gap between two
 * windows (02:00 to 06:00) it is the earlier day, since that gap is that day's overnight tail.
 */
function dayIndexOf(iso: string, days: readonly ViewDay[]): number | null {
  const located = locate(iso, days);
  if (located) return located.dayIndex;
  const t = Date.parse(iso);
  for (let i = 0; i < days.length - 1; i++) {
    if (t > days[i]!.end && t < days[i + 1]!.start) return i;
  }
  return null;
}

function groupByDay(shifts: readonly SchedulerShift[], days: readonly ViewDay[]): SchedulerShift[][] {
  const groups: SchedulerShift[][] = days.map(() => []);
  for (const s of shifts) {
    const i = dayIndexOf(s.start, days);
    if (i !== null) groups[i]!.push(s);
  }
  for (const list of groups) {
    list.sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  return groups;
}

export function Agenda(props: SchedulerProps) {
  const { timezone, view, date, resources, shifts, dayStartHour = 6, dayEndHour = 26, dayTotals, busy } = props;
  const days = useMemo(
    () => viewDays(view, date, timezone, dayStartHour, dayEndHour),
    [view, date, timezone, dayStartHour, dayEndHour],
  );
  const groups = useMemo(() => groupByDay(shifts, days), [shifts, days]);
  const names = useMemo(() => new Map(resources.map((r) => [r.id, r.label])), [resources]);

  return (
    <section className="msu-agenda" aria-label={ES_PR.scheduleLabel} aria-busy={busy ? 'true' : undefined}>
      {days.map((day, i) => (
        <AgendaDay
          key={day.date}
          day={day}
          shifts={groups[i]!}
          total={dayTotals?.[day.date]}
          names={names}
          timezone={timezone}
          onSelect={props.onSelect}
          renderShift={props.renderShift}
        />
      ))}
    </section>
  );
}

interface AgendaDayProps {
  day: ViewDay;
  shifts: readonly SchedulerShift[];
  total?: string;
  names: ReadonlyMap<string, string>;
  timezone: string;
  onSelect(id: string): void;
  renderShift?: SchedulerProps['renderShift'];
}

function AgendaDay({ day, shifts, total, names, timezone, onSelect, renderShift }: AgendaDayProps) {
  const headingId = useId();
  return (
    <section className="msu-agenda-day" aria-labelledby={headingId}>
      <h3 id={headingId}>
        <span>{AGENDA_STRINGS.dayHeading(weekdayLabel(day.date), Number(day.date.slice(8)))}</span>
        {total ? (
          <>
            {' '}
            <span className="msu-total">{total}</span>
          </>
        ) : null}
      </h3>
      {shifts.length === 0 ? (
        <p className="msu-agenda-empty">{AGENDA_STRINGS.noShifts}</p>
      ) : (
        <ul className="msu-agenda-list">
          {shifts.map((s) => (
            <li key={s.id}>
              <AgendaItem
                shift={s}
                dayDate={day.date}
                who={s.resourceId === null ? ES_PR.openShifts : (names.get(s.resourceId) ?? ES_PR.resource)}
                timezone={timezone}
                onSelect={onSelect}
                renderShift={renderShift}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface AgendaItemProps {
  shift: SchedulerShift;
  dayDate: string;
  who: string;
  timezone: string;
  onSelect(id: string): void;
  renderShift?: SchedulerProps['renderShift'];
}

function AgendaItem({ shift: s, dayDate, who, timezone, onSelect, renderShift }: AgendaItemProps) {
  const from = formatClock(Date.parse(s.start), timezone);
  const to = formatClock(Date.parse(s.end), timezone);
  const tone = ES_PR.tones[s.tone];
  const reason = conflictReasonOf(s);
  const name = [
    ES_PR.shiftLabel(s.label, weekdayLabel(dayDate), from, to, who),
    tone,
    s.readOnly ? ES_PR.readOnly : '',
    reason ? ES_PR.conflictReason(reason) : '',
  ]
    .filter(Boolean)
    .join(', ');
  const classes = ['msu-agenda-item', `msu-tone-${s.tone}`, s.readOnly ? 'msu-readonly' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      className={classes}
      aria-label={name}
      data-shift={s.id}
      data-readonly={s.readOnly ? 'true' : undefined}
      onClick={() => onSelect(s.id)}
    >
      <span className="msu-agenda-time">{AGENDA_STRINGS.timeRange(from, to)}</span>
      <span className="msu-agenda-label">{renderShift ? renderShift(s) : s.label}</span>
      <span className="msu-agenda-who">{who}</span>
      {tone ? <span className="msu-tag">{tone}</span> : null}
      {s.readOnly ? <span className="msu-tag">{ES_PR.readOnly}</span> : null}
      {reason ? <span className="msu-agenda-reason">{ES_PR.conflictReason(reason)}</span> : null}
    </button>
  );
}
