import { describe, expect, it } from 'vitest';
import type { ShiftDto } from '@mesero/contracts';
import { defaultPositionId, deriveGroups, dayTotals, gigWorkers, resourceTotals, upsertShift, type BoardShift } from './model';

function shift(overrides: Partial<BoardShift> & { id: string }): BoardShift {
  return {
    staffId: null,
    positionId: 'pos-server',
    positionCode: 'SERVER',
    status: 'PUBLISHED',
    startAt: '2026-12-07T14:00:00.000Z', // 10:00 in Puerto Rico
    endAt: '2026-12-07T22:00:00.000Z', // 18:00 in Puerto Rico
    ...overrides,
  };
}

describe('deriveGroups', () => {
  const NONE = 'Sin puesto';

  it('groups each person under the position they work most often', () => {
    const shifts = [
      shift({ id: 'a', staffId: 'p1', positionCode: 'SERVER' }),
      shift({ id: 'b', staffId: 'p1', positionCode: 'SERVER' }),
      shift({ id: 'c', staffId: 'p1', positionCode: 'COOK', positionId: 'pos-cook' }),
    ];
    expect(deriveGroups(shifts, ['p1'], NONE).get('p1')).toBe('Mesero/a');
  });

  it('breaks ties alphabetically by the position label', () => {
    // 'Bartender' sorts before 'Cocinero/a'.
    const shifts = [
      shift({ id: 'a', staffId: 'p2', positionCode: 'COOK', positionId: 'pos-cook' }),
      shift({ id: 'b', staffId: 'p2', positionCode: 'BARTENDER', positionId: 'pos-bar' }),
    ];
    expect(deriveGroups(shifts, ['p2'], NONE).get('p2')).toBe('Bartender');
  });

  it('puts people with no shifts under the no-position label, ignoring cancelled and open shifts', () => {
    const shifts = [
      shift({ id: 'a', staffId: 'p3', status: 'CANCELLED' }),
      shift({ id: 'b', staffId: null }),
    ];
    const groups = deriveGroups(shifts, ['p3', 'p4'], NONE);
    expect(groups.get('p3')).toBe(NONE);
    expect(groups.get('p4')).toBe(NONE);
  });
});

describe('defaultPositionId', () => {
  it('suggests the position of the dominant code, or null when the person has no shifts', () => {
    const shifts = [
      shift({ id: 'a', staffId: 'p1', positionCode: 'HOST', positionId: 'pos-host' }),
      shift({ id: 'b', staffId: 'p1', positionCode: 'SERVER', positionId: 'pos-server' }),
      shift({ id: 'c', staffId: 'p1', positionCode: 'SERVER', positionId: 'pos-server' }),
    ];
    expect(defaultPositionId(shifts, 'p1')).toBe('pos-server');
    expect(defaultPositionId(shifts, 'p9')).toBeNull();
  });
});

describe('totals', () => {
  it('sums scheduled hours per local day, including open shifts, and shows 0 h for empty days', () => {
    const days = ['2026-12-07', '2026-12-08'];
    const shifts = [
      shift({ id: 'a', staffId: 'p1' }), // 8 h on Dec 7
      shift({ id: 'b', staffId: null, startAt: '2026-12-07T23:00:00.000Z', endAt: '2026-12-08T01:00:00.000Z' }), // 2 h, starts Dec 7 local
      shift({ id: 'c', staffId: 'p1', status: 'CANCELLED' }),
    ];
    expect(dayTotals(shifts, days)).toEqual({ '2026-12-07': '10 h', '2026-12-08': '0 h' });
  });

  it('sums hours per person, leaving out open and cancelled shifts', () => {
    const shifts = [
      shift({ id: 'a', staffId: 'p1' }),
      shift({ id: 'b', staffId: 'p1', startAt: '2026-12-08T14:00:00.000Z', endAt: '2026-12-08T16:30:00.000Z' }),
      shift({ id: 'c', staffId: null }),
      shift({ id: 'd', staffId: 'p2', status: 'CANCELLED' }),
    ];
    expect(resourceTotals(shifts)).toEqual({ p1: '10 h 30 min' });
  });
});

describe('upsertShift', () => {
  const base = { restaurantId: 'r1', staffId: null, userId: null, staffName: null, positionId: 'pos', positionCode: 'SERVER', startAt: '2026-12-07T14:00:00.000Z', endAt: '2026-12-07T22:00:00.000Z', status: 'PUBLISHED', source: 'SCHEDULE', hourlyRateCents: null, note: null } as const;
  const a: ShiftDto = { ...base, id: 'a', version: 1 } as ShiftDto;
  const b: ShiftDto = { ...base, id: 'b', version: 1 } as ShiftDto;

  it('replaces the shift with the same id and appends new ones', () => {
    const next = upsertShift([a, b], { ...a, version: 2 });
    expect(next.map((s) => [s.id, s.version])).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
    expect(upsertShift([a], b).map((s) => s.id)).toEqual(['a', 'b']);
  });
});

describe('gigWorkers (T1300)', () => {
  const days = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
  const s = (staffId: string | null, staffName: string | null, startAt = '2026-12-10T21:15:00.000Z') => ({ staffId, staffName, startAt });

  it('lists people with a shift this week who are not staff, by their public card name, sorted', () => {
    const list = gigWorkers(
      [s('p1', 'Ana Rivera'), s('g2', 'Sofía T.'), s('g1', 'Carlos M.'), s('g2', 'Sofía T.', '2026-12-11T21:00:00.000Z'), s(null, null)],
      ['p1'],
      days,
      'Persona sin nombre',
    );
    expect(list).toEqual([
      { id: 'g1', label: 'Carlos M.' },
      { id: 'g2', label: 'Sofía T.' },
    ]);
  });

  it('is empty when every assigned shift belongs to staff, and ignores shifts that start outside the week', () => {
    expect(gigWorkers([s('p1', 'Ana Rivera'), s(null, null)], ['p1'], days, '?')).toEqual([]);
    expect(gigWorkers([s('g1', 'Sofía T.', '2026-12-07T02:00:00.000Z')], [], days, '?')).toEqual([]); // Sun 6 local
  });

  it('falls back to the unknown name only when no shift carries one', () => {
    expect(gigWorkers([s('g1', null)], [], days, 'Persona sin nombre')).toEqual([{ id: 'g1', label: 'Persona sin nombre' }]);
    expect(gigWorkers([s('g1', null), s('g1', 'Sofía T.')], [], days, 'Persona sin nombre')).toEqual([{ id: 'g1', label: 'Sofía T.' }]);
  });
});
