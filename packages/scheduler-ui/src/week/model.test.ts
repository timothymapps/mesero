import { describe, expect, it } from 'vitest';
import { formatShortRange, localDateOf } from '../time';
import type { SchedulerResource, SchedulerShift } from '../types';
import { filterByRole, moveStop, OPEN_ROW, shortNames, statusFromTone, weekCells, weekDates, weekKeyOf, weekRows } from './model';

const TZ = 'America/Puerto_Rico'; // UTC-4 all year
const nb = (s: string) => s.replaceAll(String.fromCharCode(160), ' ');

const people: SchedulerResource[] = [
  { id: 'ana', label: 'Ana Rivera', group: 'Mesero/a' },
  { id: 'luis', label: 'Luis Cruz', group: 'Cocinero/a' },
  { id: 'luisa', label: 'Luis Colón', group: 'Mesero/a' },
  { id: 'cher', label: 'Cher' },
];

const shift = (id: string, resourceId: string | null, start: string, end: string, label = 'Mesero/a'): SchedulerShift => ({
  id,
  resourceId,
  start,
  end,
  label,
  tone: 'default',
  version: 1,
});

describe('formatShortRange / localDateOf (es-PR, restaurant zone)', () => {
  it('writes the meridiem once when both ends share it, minutes only when not on the hour', () => {
    expect(nb(formatShortRange('2026-12-07T20:00:00Z', '2026-12-08T01:00:00Z', TZ))).toBe('4–9 p. m.');
    expect(nb(formatShortRange('2026-12-07T20:30:00Z', '2026-12-08T01:00:00Z', TZ))).toBe('4:30–9 p. m.');
    expect(nb(formatShortRange('2026-12-07T15:00:00Z', '2026-12-07T20:00:00Z', TZ))).toBe('11 a. m.–4 p. m.');
    expect(nb(formatShortRange('2026-12-08T02:00:00Z', '2026-12-08T06:00:00Z', TZ))).toBe('10 p. m.–2 a. m.');
    expect(nb(formatShortRange('2026-12-07T04:00:00Z', '2026-12-07T16:00:00Z', TZ))).toBe('12 a. m.–12 p. m.');
  });

  it('keeps the meridiem on the number with a no-break space', () => {
    expect(formatShortRange('2026-12-07T20:00:00Z', '2026-12-08T01:00:00Z', TZ)).toBe(`4–9${String.fromCharCode(160)}p.${String.fromCharCode(160)}m.`);
  });

  it('gives the local date, not the UTC one', () => {
    expect(localDateOf('2026-12-08T02:00:00Z', TZ)).toBe('2026-12-07');
  });
});

describe('week model', () => {
  it('lists Monday to Sunday of the week containing the date', () => {
    expect(weekDates('2026-12-10')).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
    ]);
  });

  it('shortens names to "Ana R." and keeps full names when two would collide', () => {
    const names = shortNames(people);
    expect(names.get('ana')).toBe('Ana R.');
    expect(names.get('luis')).toBe('Luis Cruz');
    expect(names.get('luisa')).toBe('Luis Colón');
    expect(names.get('cher')).toBe('Cher');
  });

  it('puts "Sin asignar" first, then people in host order with their position', () => {
    const rows = weekRows(people);
    expect(rows.map((r) => r.id)).toEqual([OPEN_ROW, 'ana', 'luis', 'luisa', 'cher']);
    expect(rows[0]).toMatchObject({ label: 'Sin asignar', short: 'Sin asignar' });
    expect(rows[1]).toMatchObject({ label: 'Ana Rivera', short: 'Ana R.', role: 'Mesero/a' });
  });

  it('T1300: puts gig workers after the roster, flagged, with short names unique across both lists', () => {
    const gigs: SchedulerResource[] = [{ id: 'g-sofia', label: 'Sofía T.', group: 'Mesero/a' }, { id: 'g-ana', label: 'Ana Rosado' }];
    const rows = weekRows(people, gigs);
    expect(rows.map((r) => r.id)).toEqual([OPEN_ROW, 'ana', 'luis', 'luisa', 'cher', 'g-sofia', 'g-ana']);
    expect(rows.filter((r) => r.gig).map((r) => r.id)).toEqual(['g-sofia', 'g-ana']);
    expect(rows[5]).toMatchObject({ label: 'Sofía T.', short: 'Sofía T.', role: 'Mesero/a', gig: true });
    // "Ana R." would be ambiguous between Ana Rivera (roster) and Ana Rosado (gig): both keep the full name.
    expect(rows.find((r) => r.id === 'ana')!.short).toBe('Ana Rivera');
    expect(rows.find((r) => r.id === 'g-ana')!.short).toBe('Ana Rosado');
  });

  it('T1300: a GIG shift of a non-roster worker lands in their row; no gig rows when none are given', () => {
    const gigs: SchedulerResource[] = [{ id: 'g-sofia', label: 'Sofía T.' }];
    const dates = weekDates('2026-12-07');
    const gigShift = { ...shift('gig', 'g-sofia', '2026-12-10T21:15:00Z', '2026-12-11T02:00:00Z'), tone: 'gig' as const };
    const cells = weekCells([gigShift], weekRows(people, gigs), dates, TZ);
    expect(cells.get('g-sofia')![3]!.map((s) => s.id)).toEqual(['gig']);
    expect(weekRows(people).some((r) => r.gig)).toBe(false);
    expect(weekRows(people, []).some((r) => r.gig)).toBe(false);
  });

  it('files each shift under the local day it starts, sorted, and drops shifts outside the week or rows', () => {
    const rows = weekRows(people);
    const dates = weekDates('2026-12-07');
    const cells = weekCells(
      [
        shift('late', 'ana', '2026-12-08T00:00:00Z', '2026-12-08T04:00:00Z'), // Mon 8 p.m. local
        shift('early', 'ana', '2026-12-07T14:00:00Z', '2026-12-07T18:00:00Z'), // Mon 10 a.m.
        shift('open', null, '2026-12-09T20:00:00Z', '2026-12-10T01:00:00Z'),
        shift('nextweek', 'ana', '2026-12-14T20:00:00Z', '2026-12-15T01:00:00Z'),
        shift('stranger', 'ghost', '2026-12-07T20:00:00Z', '2026-12-08T01:00:00Z'),
      ],
      rows,
      dates,
      TZ,
    );
    expect(cells.get('ana')![0]!.map((s) => s.id)).toEqual(['early', 'late']);
    expect(cells.get(OPEN_ROW)![2]!.map((s) => s.id)).toEqual(['open']);
    expect([...cells.values()].flat(2).map((s) => s.id).sort()).toEqual(['early', 'late', 'open']);
  });

  it('filters by role: shifts with that role, people in that position or working it', () => {
    const shifts = [
      shift('a', 'ana', '2026-12-07T20:00:00Z', '2026-12-08T01:00:00Z', 'Mesero/a'),
      shift('b', 'luis', '2026-12-08T20:00:00Z', '2026-12-09T01:00:00Z', 'Cocinero/a'),
      shift('c', 'cher', '2026-12-08T20:00:00Z', '2026-12-09T01:00:00Z', 'Mesero/a'),
      shift('d', null, '2026-12-09T20:00:00Z', '2026-12-10T01:00:00Z', 'Cocinero/a'),
    ];
    const all = filterByRole(people, shifts, null);
    expect(all.resources).toHaveLength(4);
    expect(all.shifts).toHaveLength(4);
    const servers = filterByRole(people, shifts, 'Mesero/a');
    expect(servers.resources.map((r) => r.id)).toEqual(['ana', 'luisa', 'cher']);
    expect(servers.shifts.map((s) => s.id)).toEqual(['a', 'c']);
    const cooks = filterByRole(people, shifts, 'Cocinero/a');
    expect(cooks.shifts.map((s) => s.id)).toEqual(['b', 'd']);
  });

  it('maps tones to text statuses when the host gives none', () => {
    expect(statusFromTone('open')).toEqual({ kind: 'open', label: 'Abierto' });
    expect(statusFromTone('draft')).toEqual({ kind: 'pending', label: 'Pendiente' });
    expect(statusFromTone('cancelled')).toEqual({ kind: 'cancelled', label: 'Cancelado' });
    expect(statusFromTone('default')).toEqual({ kind: 'confirmed', label: 'Confirmado' });
    expect(statusFromTone('conflict')).toBeNull();
  });
});

describe('roving focus moves', () => {
  const key = (k: string, ctrl = false) => weekKeyOf({ key: k, ctrlKey: ctrl, metaKey: false, altKey: false, shiftKey: false });
  // 3 rows × 7 days; cell (1, 2) has two cards + add, the rest only the add button.
  const stops = (row: number, col: number) => (row === 1 && col === 2 ? 3 : 1);
  const size = { rows: 3, cols: 7 };

  it('reads arrows, Home/End and Ctrl+Home/End; ignores modified arrows', () => {
    expect(key('ArrowLeft')).toBe('left');
    expect(key('Home', true)).toBe('first');
    expect(key('End')).toBe('end');
    expect(key('ArrowLeft', true)).toBeNull();
    expect(key('Enter')).toBeNull();
  });

  it('walks a cell then the rows with up/down, and clamps left/right to the other cell', () => {
    expect(moveStop({ row: 0, col: 2, idx: 0 }, 'down', size, stops)).toEqual({ row: 1, col: 2, idx: 0 });
    expect(moveStop({ row: 1, col: 2, idx: 0 }, 'down', size, stops)).toEqual({ row: 1, col: 2, idx: 1 });
    expect(moveStop({ row: 1, col: 2, idx: 2 }, 'down', size, stops)).toEqual({ row: 2, col: 2, idx: 0 });
    expect(moveStop({ row: 2, col: 2, idx: 0 }, 'up', size, stops)).toEqual({ row: 1, col: 2, idx: 2 });
    expect(moveStop({ row: 1, col: 2, idx: 2 }, 'right', size, stops)).toEqual({ row: 1, col: 3, idx: 0 });
    expect(moveStop({ row: 1, col: 1, idx: 0 }, 'right', size, stops)).toEqual({ row: 1, col: 2, idx: 0 });
  });

  it('stays put at the edges and jumps with Home/End', () => {
    expect(moveStop({ row: 0, col: 0, idx: 0 }, 'left', size, stops)).toEqual({ row: 0, col: 0, idx: 0 });
    expect(moveStop({ row: 0, col: 0, idx: 0 }, 'up', size, stops)).toEqual({ row: 0, col: 0, idx: 0 });
    expect(moveStop({ row: 2, col: 6, idx: 0 }, 'down', size, stops)).toEqual({ row: 2, col: 6, idx: 0 });
    expect(moveStop({ row: 1, col: 4, idx: 0 }, 'home', size, stops)).toEqual({ row: 1, col: 0, idx: 0 });
    expect(moveStop({ row: 1, col: 4, idx: 0 }, 'end', size, stops)).toEqual({ row: 1, col: 6, idx: 0 });
    expect(moveStop({ row: 1, col: 4, idx: 0 }, 'last', size, stops)).toEqual({ row: 2, col: 6, idx: 0 });
    expect(moveStop({ row: 1, col: 4, idx: 0 }, 'first', size, stops)).toEqual({ row: 0, col: 0, idx: 0 });
  });
});
