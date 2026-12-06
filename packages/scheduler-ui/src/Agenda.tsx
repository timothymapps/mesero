// Mobile agenda: one section per day of the view (restaurant zone), shifts sorted by start inside it.
// A shift belongs to the day its start falls in, so an overnight shift appears once. Read-only; tap selects.
// T1203: same cards as the week view (short es-PR time range, role, person, text status pill when the host passes
// `statusOf`; otherwise the tone tag) and the cobalt outline on the selected shift.
import { useId, useMemo } from 'react';
import { weekdayLabel } from './Header';
import { conflictReasonOf } from './ShiftBlock';
import { AGENDA_STRINGS, ES_PR } from './strings';
import { formatShortRange, locate, viewDays, type ViewDay } from './time';
import type { SchedulerCellNote, SchedulerProps, SchedulerShift } from './types';
import type { WeekStatus } from './week/model';

/** Agenda-only extras on top of the frozen SchedulerProps (T1203). */
export interface AgendaProps extends SchedulerProps {
  /** Text status for a shift's pill; without it the tone tag is shown. */
  statusOf?(s: SchedulerShift): WeekStatus | null;
  selectedId?: string | null;
}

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

export function Agenda(props: AgendaProps) {
  const { timezone, view, date, resources, shifts, dayStartHour = 6, dayEndHour = 26, dayTotals, busy, cellNotes } = props;
  const days = useMemo(
    () => viewDays(view, date, timezone, dayStartHour, dayEndHour),
    [view, date, timezone, dayStartHour, dayEndHour],
  );
  const groups = useMemo(() => groupByDay(shifts, days), [shifts, days]);
  const names = useMemo(() => new Map(resources.map((r) => [r.id, r.label])), [resources]);
  // T1604: who is available each day, by the host's cues (a person with no cue for a day is not listed).
  const available = useMemo(
    () =>
      days.map((day) =>
        resources.flatMap((r) => {
          const note = cellNotes?.[r.id]?.[day.date];
          return note?.available ? [{ id: r.id, name: r.label, text: note.text }] : [];
        }),
      ),
    [days, resources, cellNotes],
  );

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
          statusOf={props.statusOf}
          selectedId={props.selectedId ?? null}
          cellNotes={cellNotes}
          available={available[i]!}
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
  statusOf?: AgendaProps['statusOf'];
  selectedId: string | null;
  cellNotes?: AgendaProps['cellNotes'];
  available: readonly { id: string; name: string; text: string }[];
}

function AgendaDay({
  day,
  shifts,
  total,
  names,
  timezone,
  onSelect,
  renderShift,
  statusOf,
  selectedId,
  cellNotes,
  available,
}: AgendaDayProps) {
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
      {available.length > 0 ? (
        <div className="msu-agenda-avail-list">
          <p className="msu-agenda-avail-title">{AGENDA_STRINGS.availability}</p>
          <ul>
            {available.map((p) => (
              <li key={p.id}>
                {p.name}: <span>{p.text}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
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
                status={statusOf ? statusOf(s) : undefined}
                selected={selectedId === s.id}
                note={s.resourceId === null ? undefined : cellNotes?.[s.resourceId]?.[day.date]}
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
  /** undefined: no statusOf from the host (tone tag); null: no pill for this shift. */
  status?: WeekStatus | null;
  selected: boolean;
  /** The person's availability on this day (T1604), when the host has one. */
  note?: SchedulerCellNote;
}

function AgendaItem({ shift: s, dayDate, who, timezone, onSelect, renderShift, status, selected, note }: AgendaItemProps) {
  const range = formatShortRange(s.start, s.end, timezone);
  const pills = status !== undefined;
  const tone = pills ? (s.tone === 'conflict' ? ES_PR.tones.conflict : '') : ES_PR.tones[s.tone];
  const reason = conflictReasonOf(s);
  const name = [
    `${s.label}, ${weekdayLabel(dayDate)} ${range}, ${who}`,
    status?.label ?? '',
    tone,
    s.readOnly ? ES_PR.readOnly : '',
    reason ? ES_PR.conflictReason(reason) : '',
    note?.text ?? '',
  ]
    .filter(Boolean)
    .join(', ');
  const classes = [
    'msu-agenda-item',
    // With pills the card takes the status colours (as in the week view); without them, the timeline tone.
    pills ? `msu-wcard-${status?.kind ?? 'neutral'}` : `msu-tone-${s.tone}`,
    pills && s.tone === 'conflict' ? 'msu-wcard-conflict' : '',
    s.readOnly ? 'msu-readonly' : '',
    selected ? 'msu-wcard-selected' : '',
    note?.available ? 'msu-agenda-avail' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      className={classes}
      aria-label={name}
      data-shift={s.id}
      data-readonly={s.readOnly ? 'true' : undefined}
      aria-current={selected ? 'true' : undefined}
      onClick={() => onSelect(s.id)}
    >
      <span className="msu-agenda-time">{range}</span>
      <span className="msu-agenda-label">{renderShift ? renderShift(s) : s.label}</span>
      <span className="msu-agenda-who">{who}</span>
      {note ? <span className="msu-agenda-note">{note.text}</span> : null}
      {status?.label ? <span className={`msu-pill msu-pill-${status.kind}`}>{status.label}</span> : null}
      {tone ? <span className="msu-tag">{tone}</span> : null}
      {s.readOnly ? <span className="msu-tag">{ES_PR.readOnly}</span> : null}
      {reason ? <span className="msu-agenda-reason">{ES_PR.conflictReason(reason)}</span> : null}
    </button>
  );
}
