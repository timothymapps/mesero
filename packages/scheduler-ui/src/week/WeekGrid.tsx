// Team-by-day week view (T1203). Rows: "Sin asignar" (open shifts) then one per person ("Ana R. · Mesero/a");
// columns: the seven days, today highlighted. Each cell lists shift cards (time range, role when it differs from the
// row's, then a text status pill) and ends with an "add" button. Below the roster, a "Gigs" group (T1300) lists the
// marketplace workers booked this week; their cells end with a locked stop instead of "add" (a gig worker only
// works the shift they accepted), so every cell still has one stop for the keyboard.
//
// Keyboard: one tab stop for the whole grid (roving tabindex, ARIA grid pattern). Arrows move between cards and add
// buttons (see model.ts moveStop), Home/End and Ctrl+Home/End jump. Cards and add buttons are native buttons, so
// Enter/Space open the shift (onSelect) or create one for that person and day (onCreate).
// Plain CSS (styles.css, msu-week-*) with the brand variables; no app imports, so the package stays framework-light.
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { playFlip, prefersReducedMotion, snapshotPositions, type Positions } from '../motion/flip';
import { weekdayLabel } from '../Header';
import { conflictReasonOf } from '../ShiftBlock';
import { ES_PR, WEEK_STRINGS } from '../strings';
import { formatShortRange } from '../time';
import type { SchedulerCellNote, SchedulerResource, SchedulerShift } from '../types';
import {
  moveStop,
  OPEN_ROW,
  statusFromTone,
  weekCells,
  weekDates,
  weekKeyOf,
  weekRows,
  type Stop,
  type WeekRow,
  type WeekStatus,
} from './model';

export interface WeekGridProps {
  /** Restaurant IANA zone. Days and times use it, never the browser's zone. */
  timezone: string;
  /** Any date YYYY-MM-DD of the week to show (Monday to Sunday). */
  date: string;
  /** Today YYYY-MM-DD in the restaurant zone (host-supplied so server and client markup agree). */
  today?: string;
  /** People, in display order. `group` is the position shown after the name. */
  resources: SchedulerResource[];
  /**
   * Gig workers with a shift this week (T1300), in display order: not on the roster, shown in a "Gigs" group below
   * it. Omitted or empty: no group.
   */
  gigs?: SchedulerResource[];
  shifts: SchedulerShift[];
  /** Text status for a shift's pill. Defaults to one derived from the tone. */
  statusOf?(s: SchedulerShift): WeekStatus | null;
  /** Shift shown with the cobalt "selected" outline (e.g. the one open in the editor). */
  selectedId?: string | null;
  onSelect(id: string): void;
  /** Add button of a cell: resourceId null is the "Sin asignar" row. */
  onCreate(input: { resourceId: string | null; date: string }): void;
  busy?: boolean;
  dayTotals?: Record<string, string>;
  resourceTotals?: Record<string, string>;
  /**
   * Availability cue per person and day (T1600), host-supplied: `available` shades the cell; `text` (e.g.
   * "Disponible 4:00–12:00 a. m.") is part of the add button's name, its tooltip, and shows in the cell on hover and
   * focus, so the shading never relies on color alone. Cells without a note are not shaded.
   */
  cellNotes?: Readonly<Record<string, Readonly<Record<string, WeekCellNote>>>>;
  /** A short line under a person's name (T1600), e.g. "Sin disponibilidad compartida". */
  rowNotes?: Readonly<Record<string, string>>;
}

/** See WeekGridProps.cellNotes (the same shape as the hourly view's cue, T1604). */
export type WeekCellNote = SchedulerCellNote;

const stopKey = (s: Stop) => `${s.row}:${s.col}:${s.idx}`;

export function WeekGrid(props: WeekGridProps) {
  const { timezone, date, today, resources, gigs, shifts, selectedId, onSelect, onCreate, busy = false } = props;
  const statusOf = props.statusOf ?? ((s: SchedulerShift) => statusFromTone(s.tone));

  const dates = useMemo(() => weekDates(date), [date]);
  const rows = useMemo(() => weekRows(resources, gigs), [resources, gigs]);
  const cells = useMemo(() => weekCells(shifts, rows, dates, timezone), [shifts, rows, dates, timezone]);
  const todayIndex = today ? dates.indexOf(today) : -1;
  const helpId = useId();
  const gigsId = useId();

  // Motion (T1813). The week slides in the direction of travel (the CSS keyframes are in styles.css); a card that
  // moves to another cell (after an edit) glides from its old spot (FLIP). Both are skipped under reduced motion.
  const monday = dates[0] ?? date;
  const gridRef = useRef<HTMLTableElement>(null);
  const shownMonday = useRef(monday);
  const cardPositions = useRef<Positions | null>(null);

  useLayoutEffect(() => {
    const was = shownMonday.current;
    shownMonday.current = monday;
    const table = gridRef.current;
    if (!table || was === monday) return;
    const dir = monday > was ? 'next' : 'prev';
    table.dataset.weekDir = dir;
    table.classList.remove('msu-week-enter-next', 'msu-week-enter-prev');
    if (prefersReducedMotion()) return;
    void table.offsetWidth; // restart the keyframes when the same direction is chosen twice in a row
    table.classList.add(`msu-week-enter-${dir}`);
  }, [monday]);

  useLayoutEffect(() => {
    const table = gridRef.current;
    if (!table) return;
    if (cardPositions.current) playFlip(table, cardPositions.current, '[data-shift]', 'data-shift');
    cardPositions.current = snapshotPositions(table, '[data-shift]', 'data-shift');
  }, [shifts]);

  const stopsIn = (row: number, col: number) => (cells.get(rows[row]!.id)?.[col]?.length ?? 0) + 1;

  // Roving tab stop: the last focused stop, clamped to what exists now; by default the first row, today's column.
  const [active, setActive] = useState<Stop | null>(null);
  const tab: Stop = (() => {
    const base = active ?? { row: 0, col: Math.max(0, todayIndex), idx: 0 };
    const row = Math.min(base.row, rows.length - 1);
    return { row, col: base.col, idx: Math.min(base.idx, stopsIn(row, base.col) - 1) };
  })();
  const tabKey = stopKey(tab);

  function onKeyDown(event: KeyboardEvent<HTMLTableElement>) {
    const key = weekKeyOf(event);
    if (!key) return;
    const el = (event.target as HTMLElement).closest<HTMLElement>('[data-stop]');
    if (!el) return;
    const [row, col, idx] = el.dataset.stop!.split(':').map(Number) as [number, number, number];
    event.preventDefault();
    const next = moveStop({ row, col, idx }, key, { rows: rows.length, cols: dates.length }, stopsIn);
    setActive(next);
    event.currentTarget.querySelector<HTMLElement>(`[data-stop="${stopKey(next)}"]`)?.focus();
  }

  function renderRow(row: WeekRow, r: number) {
    const rowClass = row.id === OPEN_ROW ? 'msu-week-open' : row.gig ? 'msu-week-gig' : undefined;
    return (
      <tr key={row.id} data-row={row.id} className={rowClass}>
        <RowHeader
          row={row}
          total={row.id === OPEN_ROW ? undefined : props.resourceTotals?.[row.id]}
          note={row.id === OPEN_ROW || row.gig ? undefined : props.rowNotes?.[row.id]}
        />
        {dates.map((d, c) => {
          const list = cells.get(row.id)?.[c] ?? [];
          const day = `${weekdayLabel(d)} ${Number(d.slice(8))}`;
          const last = `${r}:${c}:${list.length}`;
          const note = row.id === OPEN_ROW || row.gig ? undefined : props.cellNotes?.[row.id]?.[d];
          const cellClass = ['msu-week-cell', c === todayIndex ? 'msu-week-today' : '', note?.available ? 'msu-week-avail' : '']
            .filter(Boolean)
            .join(' ');
          const addLabel = WEEK_STRINGS.addLabel(row.label, day);
          return (
            <td key={d} className={cellClass} data-date={d} data-available={note ? String(note.available) : undefined}>
              {note ? (
                // Shown on hover and focus (CSS); read through the add button's name, so hidden from the tree here.
                <span className="msu-week-note" aria-hidden="true">
                  {note.text}
                </span>
              ) : null}
              {list.map((s, i) => (
                <ShiftCard
                  key={s.id}
                  shift={s}
                  stop={`${r}:${c}:${i}`}
                  tabbable={tabKey === `${r}:${c}:${i}`}
                  row={row}
                  day={day}
                  timezone={timezone}
                  status={statusOf(s)}
                  selected={selectedId === s.id}
                  onSelect={onSelect}
                  onFocusStop={() => setActive({ row: r, col: c, idx: i })}
                />
              ))}
              {row.gig ? (
                // Keeps the cell's keyboard stop; nothing to create here (the server refuses new shifts for gigs).
                <button
                  type="button"
                  className={list.length ? 'msu-week-add msu-week-locked' : 'msu-week-add msu-week-add-empty msu-week-locked'}
                  data-stop={last}
                  tabIndex={tabKey === last ? 0 : -1}
                  aria-label={WEEK_STRINGS.gigLockedLabel(row.label, day)}
                  aria-disabled="true"
                  onFocus={() => setActive({ row: r, col: c, idx: list.length })}
                />
              ) : (
                <button
                  type="button"
                  className={list.length ? 'msu-week-add' : 'msu-week-add msu-week-add-empty'}
                  data-stop={last}
                  tabIndex={tabKey === last ? 0 : -1}
                  aria-label={note ? `${addLabel}, ${note.text}` : addLabel}
                  title={note?.text}
                  aria-disabled={busy ? 'true' : undefined}
                  onFocus={() => setActive({ row: r, col: c, idx: list.length })}
                  onClick={() => {
                    if (!busy) onCreate({ resourceId: row.id === OPEN_ROW ? null : row.id, date: d });
                  }}
                >
                  <span aria-hidden="true">+</span>
                </button>
              )}
            </td>
          );
        })}
      </tr>
    );
  }

  return (
    <div className="msu-week">
      <p id={helpId} className="msu-sr-only">
        {WEEK_STRINGS.keysHelp}
      </p>
      <div className="msu-week-scroll">
        <table
          ref={gridRef}
          role="grid"
          className="msu-week-grid msu-week-track"
          aria-label={WEEK_STRINGS.gridLabel}
          aria-describedby={helpId}
          aria-busy={busy ? 'true' : undefined}
          onKeyDown={onKeyDown}
        >
          <thead>
            <tr>
              <th scope="col" className="msu-week-corner">
                {WEEK_STRINGS.resource}
              </th>
              {dates.map((d, i) => (
                <DayHeader key={d} date={d} today={i === todayIndex} total={props.dayTotals?.[d]} />
              ))}
            </tr>
          </thead>
          <tbody>{rows.map((row, r) => (row.gig ? null : renderRow(row, r)))}</tbody>
          {rows.some((row) => row.gig) ? (
            <tbody aria-labelledby={gigsId} className="msu-week-gigs">
              <tr className="msu-week-group">
                <th id={gigsId} scope="rowgroup" colSpan={dates.length + 1}>
                  <span className="msu-week-group-label">{WEEK_STRINGS.gigs}</span>
                </th>
              </tr>
              {rows.map((row, r) => (row.gig ? renderRow(row, r) : null))}
            </tbody>
          ) : null}
        </table>
      </div>
    </div>
  );
}

function DayHeader({ date, today, total }: { date: string; today: boolean; total?: string }) {
  const weekday = WEEK_STRINGS.weekdays[(new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7]!;
  return (
    <th scope="col" className={today ? 'msu-week-day msu-week-today' : 'msu-week-day'} aria-current={today ? 'date' : undefined}>
      <span className="msu-week-dayname">{weekday}</span> <span className="msu-week-date">{Number(date.slice(8))}</span>
      {today ? <span className="msu-sr-only">{`, ${WEEK_STRINGS.today}`}</span> : null}
      {total ? (
        <span className="msu-week-total">
          <span className="msu-sr-only">, </span>
          {total}
        </span>
      ) : null}
    </th>
  );
}

function RowHeader({ row, total, note }: { row: WeekRow; total?: string; note?: string }) {
  const shortened = row.short !== row.label;
  return (
    <th scope="row" className="msu-week-person" title={shortened ? row.label : undefined}>
      <span className="msu-week-name">
        {shortened ? (
          <>
            <span aria-hidden="true">{row.short}</span>
            <span className="msu-sr-only">{row.label}</span>
          </>
        ) : (
          row.label
        )}
      </span>
      {row.role ? (
        // The role sits on its own line (T1307); the " · " separator is still read, just not shown.
        <span className="msu-week-role">
          <span className="msu-sr-only">{' · '}</span>
          {row.role}
        </span>
      ) : null}
      {total ? (
        <span className="msu-week-total">
          <span className="msu-sr-only">, </span>
          {total}
        </span>
      ) : null}
      {note ? (
        <span className="msu-week-rownote">
          <span className="msu-sr-only">, </span>
          {note}
        </span>
      ) : null}
    </th>
  );
}

interface ShiftCardProps {
  shift: SchedulerShift;
  stop: string;
  tabbable: boolean;
  row: WeekRow;
  day: string;
  timezone: string;
  status: WeekStatus | null;
  selected: boolean;
  onSelect(id: string): void;
  onFocusStop(): void;
}

function ShiftCard({ shift: s, stop, tabbable, row, day, timezone, status, selected, onSelect, onFocusStop }: ShiftCardProps) {
  const time = formatShortRange(s.start, s.end, timezone);
  const reason = conflictReasonOf(s);
  const conflict = s.tone === 'conflict';
  // The role is the card title in the guide; in a person's row it repeats the row header, so it is shown only when
  // it differs (always in "Sin asignar").
  const showRole = row.id === OPEN_ROW || s.label !== row.role;
  const name = WEEK_STRINGS.cardLabel([
    time,
    s.label,
    row.label,
    day,
    status?.label ?? '',
    conflict ? WEEK_STRINGS.conflict : '',
    reason ? ES_PR.conflictReason(reason) : '',
    s.readOnly ? ES_PR.readOnly : '',
  ]);
  const classes = [
    'msu-wcard',
    `msu-wcard-${status?.kind ?? 'neutral'}`,
    conflict ? 'msu-wcard-conflict' : '',
    selected ? 'msu-wcard-selected' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      type="button"
      className={classes}
      data-shift={s.id}
      data-stop={stop}
      tabIndex={tabbable ? 0 : -1}
      aria-label={name}
      aria-current={selected ? 'true' : undefined}
      title={reason}
      onFocus={onFocusStop}
      onClick={() => onSelect(s.id)}
    >
      <span className="msu-wcard-time">{time}</span>
      {showRole ? <span className="msu-wcard-role">{s.label}</span> : null}
      {conflict ? <span className="msu-wcard-flag">{WEEK_STRINGS.conflict}</span> : null}
      {reason ? <span className="msu-wcard-reason">{reason}</span> : null}
      {status?.label ? <span className={`msu-pill msu-pill-${status.kind}`}>{status.label}</span> : null}
    </button>
  );
}
