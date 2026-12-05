import { describe, expect, it } from 'vitest';
import type { ShiftDto, StaffDto } from '@mesero/contracts';
import {
  positionLabel,
  createToBody,
  moveFollowUp,
  moveToPatch,
  resizeToPatch,
  shiftTone,
  toSchedulerResources,
  toSchedulerShift,
  type MovePlan,
} from './adapter';

const RESTAURANT = 'rest-1';
const POSITION = 'pos-server';

function shift(overrides: Partial<ShiftDto> = {}): ShiftDto {
  return {
    id: 'shf-1',
    restaurantId: RESTAURANT,
    staffId: 'stf-1',
    userId: 'usr-1',
    staffName: 'Ana Rivera',
    positionId: POSITION,
    positionCode: 'SERVER',
    startAt: '2026-12-03T16:00:00.000Z',
    endAt: '2026-12-03T22:00:00.000Z',
    status: 'ASSIGNED',
    source: 'SCHEDULE',
    hourlyRateCents: null,
    note: null,
    version: 3,
    ...overrides,
  };
}

function staff(overrides: Partial<StaffDto> = {}): StaffDto {
  return {
    staffId: 'stf-1',
    userId: 'usr-1',
    displayName: 'Ana Rivera',
    engagement: 'PERMANENT',
    status: 'ACTIVE',
    ...overrides,
  };
}

describe('toSchedulerResources', () => {
  it('keeps only ACTIVE staff, keyed by staffId, in input order', () => {
    const resources = toSchedulerResources([
      staff({ staffId: 'stf-b', displayName: 'Beto' }),
      staff({ staffId: 'stf-x', displayName: 'Ex', status: 'ENDED' }),
      staff({ staffId: 'stf-a', displayName: 'Ana', status: 'ACTIVE' }),
      staff({ staffId: 'stf-p', displayName: 'Pendiente', status: 'PENDING' }),
    ]);
    expect(resources.map((r) => [r.id, r.label])).toEqual([
      ['stf-b', 'Beto'],
      ['stf-a', 'Ana'],
    ]);
  });

  it('leaves group undefined because StaffDto carries no position', () => {
    const resources = toSchedulerResources([staff()], []);
    expect(resources[0]?.group).toBeUndefined();
  });
});

describe('shiftTone precedence', () => {
  // Each row: [shift overrides, conflict reason, expected tone]. The first matching rule wins.
  const table: Array<[string, Partial<ShiftDto>, string | undefined, string]> = [
    ['assigned, no flags -> default', {}, undefined, 'default'],
    ['cancelled beats everything', { status: 'CANCELLED', staffId: null, source: 'GIG' }, 'choca', 'cancelled'],
    ['cancelled beats conflict', { status: 'CANCELLED' }, 'choca', 'cancelled'],
    ['conflict beats open', { staffId: null }, 'choca', 'conflict'],
    ['conflict beats gig', { source: 'GIG' }, 'choca', 'conflict'],
    ['conflict beats draft', { status: 'DRAFT' }, 'choca', 'conflict'],
    ['open (staffId null) beats gig', { staffId: null, source: 'GIG' }, undefined, 'open'],
    ['open beats draft', { staffId: null, status: 'DRAFT' }, undefined, 'open'],
    ['gig beats draft', { source: 'GIG', status: 'DRAFT' }, undefined, 'gig'],
    ['draft', { status: 'DRAFT' }, undefined, 'draft'],
    ['published assigned gig -> gig', { source: 'GIG', status: 'ASSIGNED' }, undefined, 'gig'],
    ['published open shift -> open', { staffId: null, status: 'PUBLISHED' }, undefined, 'open'],
  ];
  it.each(table)('%s', (_name, overrides, reason, expected) => {
    expect(shiftTone(shift(overrides), reason)).toBe(expected);
  });
});

describe('toSchedulerShift', () => {
  it('maps identity, times, label, version and readOnly', () => {
    const s = toSchedulerShift(shift());
    expect(s).toMatchObject({
      id: 'shf-1',
      resourceId: 'stf-1',
      start: '2026-12-03T16:00:00.000Z',
      end: '2026-12-03T22:00:00.000Z',
      label: 'Mesero/a',
      tone: 'default',
      version: 3,
      readOnly: false,
    });
    expect(s.meta).toEqual({ positionId: POSITION, positionCode: 'SERVER', status: 'ASSIGNED', source: 'SCHEDULE' });
  });

  it('open shift: resourceId null, tone open', () => {
    const s = toSchedulerShift(shift({ staffId: null, status: 'PUBLISHED' }));
    expect(s.resourceId).toBeNull();
    expect(s.tone).toBe('open');
  });

  it('a custom position shows its own name; a standard position keeps the code label', () => {
    const names = { 'pos-barista': 'Barista', [shift().positionId]: 'Mesero de salón' };
    const custom = toSchedulerShift(shift({ positionId: 'pos-barista', positionCode: 'OTHER' }), { positionNames: names });
    expect(custom.label).toBe('Barista');
    const standard = toSchedulerShift(shift(), { positionNames: names });
    expect(standard.label).toBe('Mesero/a');
  });

  it('a custom position with no known name falls back to the code label', () => {
    const s = toSchedulerShift(shift({ positionId: 'pos-unknown', positionCode: 'OTHER' }), { positionNames: {} });
    expect(s.label).toBe('Otro');
  });

  it('gig shift keeps its source in meta', () => {
    const s = toSchedulerShift(shift({ source: 'GIG', hourlyRateCents: 1500 }));
    expect(s.tone).toBe('gig');
    expect(s.meta?.source).toBe('GIG');
  });

  it('draft shift', () => {
    expect(toSchedulerShift(shift({ status: 'DRAFT' })).tone).toBe('draft');
  });

  it('cancelled shift is read-only and cancelled', () => {
    const s = toSchedulerShift(shift({ status: 'CANCELLED' }));
    expect(s.tone).toBe('cancelled');
    expect(s.readOnly).toBe(true);
  });

  it('conflict reason from opts makes a conflict tone and is kept in meta', () => {
    const s = toSchedulerShift(shift(), { conflictReasons: { 'shf-1': 'Se solapa con Dorado' } });
    expect(s.tone).toBe('conflict');
    expect(s.meta?.conflictReason).toBe('Se solapa con Dorado');
  });

  it('a reason for another shift id is ignored', () => {
    const s = toSchedulerShift(shift(), { conflictReasons: { 'shf-other': 'x' } });
    expect(s.tone).toBe('default');
    expect(s.meta?.conflictReason).toBeUndefined();
  });
});

describe('round trip DTO -> SchedulerShift -> handler input', () => {
  it('moveToPatch with no change is a no-op (null)', () => {
    const dto = shift();
    const widget = toSchedulerShift(dto);
    expect(moveToPatch(widget, dto)).toBeNull();
  });

  it('no-op also holds for open shifts moved to the open row', () => {
    const dto = shift({ staffId: null, status: 'PUBLISHED' });
    expect(moveToPatch(toSchedulerShift(dto), dto)).toBeNull();
  });

  it('same instant written with another offset is still a no-op', () => {
    const dto = shift();
    expect(
      moveToPatch({ id: dto.id, version: dto.version, resourceId: 'stf-1', start: '2026-12-03T12:00:00-04:00', end: '2026-12-03T18:00:00-04:00' }, dto),
    ).toBeNull();
  });
});

describe('moveToPatch', () => {
  const dto = shift();
  const base = { id: 'shf-1', version: 3, resourceId: 'stf-1', start: dto.startAt, end: dto.endAt };

  it('time only -> patch with version, startAt, endAt', () => {
    const plan = moveToPatch({ ...base, start: '2026-12-03T17:00:00.000Z', end: '2026-12-03T23:00:00.000Z' }, dto);
    expect(plan).toEqual({
      kind: 'patch',
      body: { version: 3, startAt: '2026-12-03T17:00:00.000Z', endAt: '2026-12-03T23:00:00.000Z' },
    });
  });

  it('resource to another person, same time -> assign', () => {
    const plan = moveToPatch({ ...base, resourceId: 'stf-2' }, dto);
    expect(plan).toEqual({ kind: 'assign', body: { version: 3, staffId: 'stf-2' } });
  });

  it('person to the open row, same time -> unassign', () => {
    const plan = moveToPatch({ ...base, resourceId: null }, dto);
    expect(plan).toEqual({ kind: 'unassign', body: { version: 3 } });
  });

  it('open shift onto a person, same time -> assign', () => {
    const open = shift({ staffId: null, status: 'PUBLISHED' });
    const plan = moveToPatch({ ...base, resourceId: 'stf-9' }, open);
    expect(plan).toEqual({ kind: 'assign', body: { version: 3, staffId: 'stf-9' } });
  });

  it('both changed -> reassign-and-move, patch first, follow-up uses the patched version', () => {
    const plan = moveToPatch({ ...base, resourceId: 'stf-2', start: '2026-12-03T17:00:00.000Z' }, dto) as MovePlan;
    expect(plan.kind).toBe('reassign-and-move');
    if (plan.kind !== 'reassign-and-move') return;
    expect(plan.steps[0]).toEqual({
      kind: 'patch',
      body: { version: 3, startAt: '2026-12-03T17:00:00.000Z', endAt: dto.endAt },
    });
    expect(moveFollowUp(plan, 4)).toEqual({ kind: 'assign', body: { version: 4, staffId: 'stf-2' } });
  });

  it('both changed onto the open row -> patch then unassign', () => {
    const plan = moveToPatch({ ...base, resourceId: null, end: '2026-12-03T23:00:00.000Z' }, dto) as MovePlan;
    expect(plan.kind).toBe('reassign-and-move');
    if (plan.kind !== 'reassign-and-move') return;
    expect(moveFollowUp(plan, 4)).toEqual({ kind: 'unassign', body: { version: 4 } });
  });
});

describe('resizeToPatch', () => {
  it('returns a patch body with the new edges', () => {
    expect(resizeToPatch({ id: 'shf-1', version: 7, start: 'a', end: 'b' })).toEqual({
      version: 7,
      startAt: 'a',
      endAt: 'b',
    });
  });
});

describe('createToBody', () => {
  const ctx = { restaurantId: RESTAURANT, positionId: POSITION };
  const start = '2026-12-03T22:00:00.000Z';
  const end = '2026-12-04T06:00:00.000Z';

  it('person row: includes staffId and SCHEDULE source', () => {
    expect(createToBody({ resourceId: 'stf-1', start, end }, ctx)).toEqual({
      restaurantId: RESTAURANT,
      positionId: POSITION,
      startAt: start,
      endAt: end,
      source: 'SCHEDULE',
      staffId: 'stf-1',
    });
  });

  it('open row: no staffId key at all', () => {
    const body = createToBody({ resourceId: null, start, end }, ctx);
    expect(body).toEqual({ restaurantId: RESTAURANT, positionId: POSITION, startAt: start, endAt: end, source: 'SCHEDULE' });
    expect('staffId' in body).toBe(false);
  });
});

describe('contract parity', () => {
  it('create body parses against CreateShiftBody', async () => {
    const { CreateShiftBody } = await import('@mesero/contracts');
    const body = createToBody(
      { resourceId: 'stf-1', start: '2026-12-03T22:00:00.000Z', end: '2026-12-04T06:00:00.000Z' },
      { restaurantId: RESTAURANT, positionId: POSITION },
    );
    expect(CreateShiftBody.safeParse(body).success).toBe(true);
  });

  it('patch body parses against PatchShiftBody', async () => {
    const { PatchShiftBody } = await import('@mesero/contracts');
    const body = resizeToPatch({ id: 'shf-1', version: 1, start: '2026-12-03T22:00:00.000Z', end: '2026-12-04T06:00:00.000Z' });
    expect(PatchShiftBody.safeParse(body).success).toBe(true);
  });
});

describe('positionLabel (T1401)', () => {
  it('uses the name only for a custom position', () => {
    expect(positionLabel('OTHER', 'Barista')).toBe('Barista');
    expect(positionLabel('OTHER', undefined)).toBe('Otro');
    expect(positionLabel('SERVER', 'Mesero de salón')).toBe('Mesero/a');
  });
});
