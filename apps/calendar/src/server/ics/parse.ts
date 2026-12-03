// Pure ICS → busy intervals. No database, no network, no logging of input.
// Everything that is not a busy time (SUMMARY, ATTENDEE, URL, ATTACH, ...) is never read.
import ICAL from 'ical.js';
import { CalendarError } from '../errors';

/** Hard cap on recurrence iterator steps across one file, counted before and inside the window. */
export const MAX_STEPS = 50_000;

const DAY_MS = 86_400_000;
/** America/Puerto_Rico is UTC-4 all year. Floating and all-day values are read in this zone. */
const PR_OFFSET_MS = 4 * 3_600_000;
/** Occurrence instants may differ from wall-clock order by at most the UTC offset span (< 26h). */
const ORDER_MARGIN_MS = 2 * DAY_MS;

export interface BusyInterval {
  start: Date;
  end: Date;
}

export interface ParseOptions {
  now: Date;
  pastDays: number;
  futureDays: number;
  maxOccurrences: number;
}

type Time = InstanceType<typeof ICAL.Time>;
type Component = InstanceType<typeof ICAL.Component>;

const invalid = () => new CalendarError('UNPROCESSABLE', 'invalid calendar');

/**
 * Busy intervals of a calendar, clipped to [now - pastDays, now + futureDays], merged and sorted.
 * Throws CalendarError UNPROCESSABLE for anything that is not a parseable VCALENDAR, for an unknown TZID,
 * and when the occurrence or iterator-step caps are exceeded.
 */
export function parseBusy(text: string, opts: ParseOptions): BusyInterval[] {
  const winStart = opts.now.getTime() - opts.pastDays * DAY_MS;
  const winEnd = opts.now.getTime() + opts.futureDays * DAY_MS;
  const budget = { steps: 0, kept: 0 };
  const found: [number, number][] = [];
  const keep = (start: number, end: number) => {
    budget.kept += 1;
    if (budget.kept > opts.maxOccurrences) throw new CalendarError('UNPROCESSABLE', 'too many occurrences');
    found.push([Math.max(start, winStart), Math.min(end, winEnd)]);
  };

  try {
    const root = new ICAL.Component(ICAL.parse(text));
    if (root.name !== 'vcalendar') throw invalid();
    const vevents = root.getAllSubcomponents('vevent');
    const tzids = new Set(root.getAllSubcomponents('vtimezone').map((z) => String(z.getFirstPropertyValue('tzid'))));
    for (const v of vevents) {
      for (const p of v.getAllProperties()) {
        const tzid = p.getParameter('tzid');
        if (typeof tzid === 'string' && !tzids.has(tzid)) throw invalid();
      }
    }

    // Group by UID: masters expand, RECURRENCE-ID overrides replace single instances.
    const groups = new Map<string, { masters: Component[]; overrides: Component[] }>();
    vevents.forEach((v, i) => {
      const uid = String(v.getFirstPropertyValue('uid') ?? `\u0000${i}`);
      const g = groups.get(uid) ?? { masters: [], overrides: [] };
      if (v.getFirstProperty('recurrence-id')) g.overrides.push(v);
      else g.masters.push(v);
      groups.set(uid, g);
    });

    for (const { masters, overrides } of groups.values()) {
      const replaced = new Set<number>();
      for (const o of overrides) {
        const rid = o.getFirstPropertyValue('recurrence-id') as Time | null;
        if (rid) replaced.add(instantOf(rid));
      }

      for (const m of masters) {
        if (!isBusy(m)) continue;
        const dtstart = timeOf(m, 'dtstart');
        if (!dtstart) continue;
        const durMs = durationOf(m, dtstart);
        if (durMs === null) continue;
        const expansion = new ICAL.RecurExpansion({ dtstart, component: m });
        for (;;) {
          const occ = expansion.next();
          budget.steps += 1;
          if (budget.steps > MAX_STEPS) throw new CalendarError('UNPROCESSABLE', 'recurrence limit exceeded');
          if (!occ) break;
          const start = instantOf(occ);
          if (start > winEnd + ORDER_MARGIN_MS) break;
          if (replaced.has(start)) continue;
          if (start < winEnd && start + durMs > winStart) keep(start, start + durMs);
        }
      }

      for (const o of overrides) {
        if (!isBusy(o)) continue;
        const dtstart = timeOf(o, 'dtstart');
        if (!dtstart) continue;
        const durMs = durationOf(o, dtstart);
        if (durMs === null) continue;
        const start = instantOf(dtstart);
        if (start < winEnd && start + durMs > winStart) keep(start, start + durMs);
      }
    }
  } catch (e) {
    if (e instanceof CalendarError) throw e;
    throw invalid();
  }

  return mergeIntervals(found);
}

/** Skips CANCELLED and TRANSPARENT events. */
function isBusy(c: Component): boolean {
  const status = String(c.getFirstPropertyValue('status') ?? '').toUpperCase();
  const transp = String(c.getFirstPropertyValue('transp') ?? '').toUpperCase();
  return status !== 'CANCELLED' && transp !== 'TRANSPARENT';
}

function timeOf(c: Component, name: string): Time | null {
  const v = c.getFirstPropertyValue(name) as Time | null;
  return v ?? null;
}

/** Length of one occurrence in ms: DTEND - DTSTART, else DURATION, else one day for dates. Null when not positive. */
function durationOf(c: Component, dtstart: Time): number | null {
  let ms: number;
  const dtend = timeOf(c, 'dtend');
  const duration = c.getFirstPropertyValue('duration') as { toSeconds(): number } | null;
  if (dtend) ms = instantOf(dtend) - instantOf(dtstart);
  else if (duration) ms = duration.toSeconds() * 1000;
  else if (dtstart.isDate) ms = DAY_MS;
  else return null;
  return ms > 0 ? ms : null;
}

/** UTC instant of an ICAL time: TZID zones via their VTIMEZONE, floating and dates in America/Puerto_Rico. */
function instantOf(t: Time): number {
  if (t.isDate) return Date.UTC(t.year, t.month - 1, t.day) + PR_OFFSET_MS;
  if (t.zone === ICAL.Timezone.localTimezone) {
    return Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second) + PR_OFFSET_MS;
  }
  return t.toUnixTime() * 1000;
}

/** Merges overlapping and touching intervals; output sorted by start. */
export function mergeIntervals(list: [number, number][]): BusyInterval[] {
  const sorted = list.filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: [number, number][] = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out.map(([s, e]) => ({ start: new Date(s), end: new Date(e) }));
}
