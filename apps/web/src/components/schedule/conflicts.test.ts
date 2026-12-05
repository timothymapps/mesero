// T1600: conflict reasons per kind and the week-grid availability cues (adapter.ts, pure).
import { describe, expect, it } from 'vitest';
import { esPR } from '@mesero/ui/i18n';
import type { ShiftDto } from '@mesero/contracts';
import {
  cellNotes,
  conflictReasons,
  shiftConflicts,
  toSchedulerShift,
  type BoardAvailability,
  type StaffAvailability,
} from './adapter';

const a = esPR.owner.schedule.availability;
const LABELS = { TIME_OFF: a.timeOff, OVERLAP: a.overlap, OUTSIDE_AVAILABILITY: a.outside };

// Puerto Rico is UTC-4 all year: Tuesday 2027-03-02 17:00-23:00 local = 21:00Z-03:00Z.
type S = Pick<ShiftDto, 'id' | 'staffId' | 'status' | 'startAt' | 'endAt'>;
const shift = (over: Partial<S> = {}): S => ({
  id: 'shf-1',
  staffId: 'stf-val',
  status: 'DRAFT',
  startAt: '2027-03-02T21:00:00.000Z',
  endAt: '2027-03-03T03:00:00.000Z',
  ...over,
});

/** Wednesday to Sunday 10:00-24:00 local (Valeria in DEMO3): no Tuesday window. */
const valeria: StaffAvailability = {
  shared: true,
  windows: ['03', '04', '05', '06', '07'].map((d) => ({
    startAt: `2027-03-${d}T14:00:00.000Z`,
    endAt: `2027-03-${String(Number(d) + 1).padStart(2, '0')}T04:00:00.000Z`,
  })),
  busy: [],
};

const board = (people: Record<string, StaffAvailability> | null, timeOff: BoardAvailability['timeOff'] = []): BoardAvailability => ({
  people,
  timeOff,
});

describe('shiftConflicts / conflictReasons (T1600)', () => {
  it('outside the shared availability → "Fuera de su disponibilidad"', () => {
    expect(conflictReasons([shift()], board({ 'stf-val': valeria }), LABELS)).toEqual({ 'shf-1': 'Fuera de su disponibilidad' });
  });

  it('a shift fully inside a window has no conflict; one that runs past its end does', () => {
    const wed = shift({ startAt: '2027-03-03T21:00:00.000Z', endAt: '2027-03-04T03:00:00.000Z' });
    const late = shift({ id: 'shf-2', startAt: '2027-03-04T22:00:00.000Z', endAt: '2027-03-05T05:00:00.000Z' });
    expect(shiftConflicts([wed, late], board({ 'stf-val': valeria }))).toEqual({ 'shf-2': 'OUTSIDE_AVAILABILITY' });
  });

  it('touching windows count as one (a shift across midnight between two windows is covered)', () => {
    const person: StaffAvailability = {
      shared: true,
      windows: [
        { startAt: '2027-03-02T20:00:00.000Z', endAt: '2027-03-03T04:00:00.000Z' },
        { startAt: '2027-03-03T04:00:00.000Z', endAt: '2027-03-03T06:00:00.000Z' },
      ],
      busy: [],
    };
    const s = shift({ startAt: '2027-03-03T02:00:00.000Z', endAt: '2027-03-03T05:00:00.000Z' });
    expect(shiftConflicts([s], board({ 'stf-val': person }))).toEqual({});
  });

  it('on an approved day off → "Tiene el día libre aprobado" (wins over the others)', () => {
    const timeOff = [{ staffId: 'stf-val', startAt: '2027-03-02T04:00:00.000Z', endAt: '2027-03-03T04:00:00.000Z' }];
    expect(conflictReasons([shift()], board({ 'stf-val': valeria }, timeOff), LABELS)).toEqual({
      'shf-1': 'Tiene el día libre aprobado',
    });
    // Another person's day off does not count.
    const other = [{ ...timeOff[0]!, staffId: 'stf-ana' }];
    expect(shiftConflicts([shift()], board(null, other))).toEqual({});
  });

  it('two of their shifts on the board overlapping → "Ya tiene un turno a esa hora" on both', () => {
    const second = shift({ id: 'shf-2', startAt: '2027-03-02T23:00:00.000Z', endAt: '2027-03-03T01:00:00.000Z' });
    expect(conflictReasons([shift(), second], board(null), LABELS)).toEqual({
      'shf-1': 'Ya tiene un turno a esa hora',
      'shf-2': 'Ya tiene un turno a esa hora',
    });
  });

  it('busy elsewhere (no name, no kind) → "Ya tiene un turno a esa hora"; back-to-back is fine', () => {
    const hector: StaffAvailability = {
      shared: true,
      windows: [{ startAt: '2027-03-06T20:00:00.000Z', endAt: '2027-03-07T04:00:00.000Z' }],
      busy: [{ startAt: '2027-03-06T21:00:00.000Z', endAt: '2027-03-07T03:00:00.000Z' }],
    };
    const sat = shift({ staffId: 'stf-hec', startAt: '2027-03-06T21:00:00.000Z', endAt: '2027-03-07T03:00:00.000Z' });
    expect(conflictReasons([sat], board({ 'stf-hec': hector }), LABELS)).toEqual({ 'shf-1': 'Ya tiene un turno a esa hora' });
    const after = shift({ staffId: 'stf-hec', startAt: '2027-03-07T03:00:00.000Z', endAt: '2027-03-07T04:00:00.000Z' });
    expect(shiftConflicts([after], board({ 'stf-hec': hector }))).toEqual({});
  });

  it('never shared, open, cancelled or availability unknown → no availability conflict', () => {
    const unshared: StaffAvailability = { shared: false, windows: [], busy: [] };
    expect(shiftConflicts([shift()], board({ 'stf-val': unshared }))).toEqual({});
    expect(shiftConflicts([shift()], board(null))).toEqual({});
    expect(shiftConflicts([shift({ staffId: null })], board({ 'stf-val': valeria }))).toEqual({});
    expect(shiftConflicts([shift({ status: 'CANCELLED' })], board({ 'stf-val': valeria }))).toEqual({});
    // A cancelled shift does not overlap anything either.
    expect(shiftConflicts([shift(), shift({ id: 'shf-2', status: 'CANCELLED' })], board(null))).toEqual({});
  });

  it('the reason reaches the widget: conflict tone and meta.conflictReason', () => {
    const dto = {
      ...shift(),
      restaurantId: 'r',
      userId: 'u',
      staffName: 'Valeria',
      positionId: 'p',
      positionCode: 'SERVER',
      source: 'SCHEDULE',
      hourlyRateCents: null,
      note: null,
      version: 1,
    } as ShiftDto;
    const s = toSchedulerShift(dto, { conflictReasons: conflictReasons([dto], board({ 'stf-val': valeria }), LABELS) });
    expect(s.tone).toBe('conflict');
    expect(s.meta?.conflictReason).toBe('Fuera de su disponibilidad');
  });
});

describe('cellNotes (T1600)', () => {
  const days = [
    { day: '2027-03-02', startAt: '2027-03-02T04:00:00.000Z', endAt: '2027-03-03T04:00:00.000Z' },
    { day: '2027-03-03', startAt: '2027-03-03T04:00:00.000Z', endAt: '2027-03-04T04:00:00.000Z' },
  ];
  const labels = { available: a.available, notAvailable: a.notAvailable, dayOff: a.dayOff, busy: a.busy };
  const fmt = (s: string, e: string) => `${s.slice(11, 16)}-${e.slice(11, 16)}`;

  it('shared: shaded days with their hours, "No disponible" elsewhere; unshared people get no notes', () => {
    const notes = cellNotes(
      board({ 'stf-val': valeria, 'stf-ana': { shared: false, windows: [], busy: [] } }),
      ['stf-val', 'stf-ana'],
      days,
      labels,
      fmt,
    );
    expect(notes['stf-ana']).toBeUndefined();
    expect(notes['stf-val']).toEqual({
      '2027-03-02': { available: false, text: 'No disponible' },
      '2027-03-03': { available: true, text: 'Disponible 14:00-04:00' },
    });
  });

  it('a day off is mentioned and not shaded; busy time adds only the word "ocupado"', () => {
    const person = { ...valeria, busy: [{ startAt: '2027-03-03T20:00:00.000Z', endAt: '2027-03-03T22:00:00.000Z' }] };
    const timeOff = [{ staffId: 'stf-val', startAt: '2027-03-03T04:00:00.000Z', endAt: '2027-03-04T04:00:00.000Z' }];
    const notes = cellNotes(board({ 'stf-val': person }, timeOff), ['stf-val'], days, labels, fmt);
    expect(notes['stf-val']!['2027-03-03']).toEqual({
      available: false,
      text: 'Disponible 14:00-04:00 · Día libre aprobado · ocupado',
    });
    expect(notes['stf-val']!['2027-03-03']!.text).not.toContain('20:00');
  });
});
