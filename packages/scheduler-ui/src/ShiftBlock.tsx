// One shift segment inside a row: a gridcell wrapper around a positioned button. A shift that crosses a day
// window edge gives one block per day (see segmentsOf). Tone is shown by colour, border style and a visible tag.
import type { CSSProperties, ReactNode } from 'react';
import { ES_PR } from './strings';
import { formatClock, type Segment, type ViewDay } from './time';
import type { SchedulerShift } from './types';
import { weekdayLabel } from './Header';

export interface ShiftBlockProps {
  shift: SchedulerShift;
  segment: Segment;
  day: ViewDay;
  dayCount: number;
  lane: number;
  timezone: string;
  /** Name of the row's person, or the open-shift label. */
  who: string;
  onSelect(id: string): void;
  renderShift?(s: SchedulerShift): ReactNode;
}

/** Host-supplied reason for a conflict, read from `meta.conflictReason` when it is a string. */
export function conflictReasonOf(s: SchedulerShift): string | undefined {
  const reason = s.meta?.conflictReason;
  return s.tone === 'conflict' && typeof reason === 'string' && reason !== '' ? reason : undefined;
}

export function ShiftBlock({ shift: s, segment: seg, day, dayCount, lane, timezone, who, onSelect, renderShift }: ShiftBlockProps) {
  const left = ((seg.dayIndex + seg.startFrac) / dayCount) * 100;
  const width = ((seg.endFrac - seg.startFrac) / dayCount) * 100;
  const tone = ES_PR.tones[s.tone];
  const reason = conflictReasonOf(s);
  const name = [
    ES_PR.shiftLabel(
      s.label,
      weekdayLabel(day.date),
      formatClock(Date.parse(s.start), timezone),
      formatClock(Date.parse(s.end), timezone),
      who,
    ),
    tone,
    s.readOnly ? ES_PR.readOnly : '',
    reason ? ES_PR.conflictReason(reason) : '',
  ]
    .filter(Boolean)
    .join(', ');

  const classes = [
    'msu-shift',
    `msu-tone-${s.tone}`,
    s.readOnly ? 'msu-readonly' : '',
    seg.clippedStart ? 'msu-clip-start' : '',
    seg.clippedEnd ? 'msu-clip-end' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const style = { left: `${left}%`, width: `${width}%`, ['--msu-lane' as string]: lane } as CSSProperties;

  return (
    <div role="gridcell" className="msu-cell" aria-readonly={s.readOnly ? 'true' : undefined}>
      <button
        type="button"
        className={classes}
        style={style}
        aria-label={name}
        title={reason}
        data-shift={s.id}
        data-readonly={s.readOnly ? 'true' : undefined}
        onClick={() => onSelect(s.id)}
      >
        <span className="msu-label">{renderShift ? renderShift(s) : s.label}</span>
        {tone ? <span className="msu-tag">{tone}</span> : null}
        {s.readOnly ? <span className="msu-tag">{ES_PR.readOnly}</span> : null}
      </button>
    </div>
  );
}
