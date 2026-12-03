import { describe, expect, it } from 'vitest';
import { viewDays } from '../time';
import type { SchedulerShift } from '../types';
import { gridOf } from './geometry';
import { planCreate, planMove, planResize } from './gestures';

const TZ = 'America/Puerto_Rico';
const loc = (date: string, hhmm: string) => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = hhmm.split(':').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, d, hh + 4, mm)).toISOString();
};
const grid = gridOf(viewDays('week', '2027-03-04', TZ, 6, 26), 6, 26, 15);
const shift = (over: Partial<SchedulerShift> = {}): SchedulerShift => ({
  id: 's1',
  resourceId: 'p0',
  start: loc('2027-03-01', '10:00'),
  end: loc('2027-03-01', '14:00'),
  label: 'Mesero',
  tone: 'default',
  version: 4,
  ...over,
});

describe('planMove', () => {
  it('plans a move in time with the host version and the same person', () => {
    expect(planMove(shift(), 'p0', 50, 700, grid)).toEqual({
      type: 'move',
      id: 's1',
      version: 4,
      resourceId: 'p0',
      start: loc('2027-03-01', '20:00'),
      end: loc('2027-03-02', '00:00'),
    });
  });

  it('plans an unassign when dropped on the open row (resourceId null)', () => {
    expect(planMove(shift(), null, 0, 700, grid)).toMatchObject({ type: 'move', resourceId: null });
  });

  it('plans an assign when an open shift is dropped on a person', () => {
    expect(planMove(shift({ resourceId: null }), 'p1', 0, 700, grid)).toMatchObject({ resourceId: 'p1' });
  });

  it('returns null when nothing changed (same row, same snapped time), so no handler runs', () => {
    expect(planMove(shift(), 'p0', 0, 700, grid)).toBeNull();
    // 0.5 px = 6 min, which rounds to 0 at 15-minute snap: still the same time.
    expect(planMove(shift(), 'p0', 0.5, 700, grid)).toBeNull();
  });

  it('returns null for a read-only shift', () => {
    expect(planMove(shift({ readOnly: true }), 'p1', 100, 700, grid)).toBeNull();
  });
});

describe('planResize', () => {
  it('plans an end-edge resize keeping the start and the version', () => {
    expect(planResize(shift(), 'end', 30, 700, grid)).toEqual({
      type: 'resize',
      id: 's1',
      version: 4,
      start: loc('2027-03-01', '10:00'),
      end: loc('2027-03-01', '20:00'),
    });
  });

  it('returns null when the edge did not move after snapping', () => {
    expect(planResize(shift(), 'start', 0, 700, grid)).toBeNull();
  });

  it('returns null for a read-only shift', () => {
    expect(planResize(shift({ readOnly: true }), 'end', 60, 700, grid)).toBeNull();
  });
});

describe('planCreate', () => {
  it('plans a create on a row, with resourceId null for the open row', () => {
    expect(planCreate(null, 60, 90, 700, grid)).toEqual({
      type: 'create',
      resourceId: null,
      start: loc('2027-03-01', '18:00'),
      end: loc('2027-03-02', '00:00'),
    });
  });

  it('returns null without a track width', () => {
    expect(planCreate('p0', 0, 10, 0, grid)).toBeNull();
  });
});
