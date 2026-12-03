import { describe, expect, it } from 'vitest';
import { toSchedulerResources, toSchedulerShift } from '../../../components/schedule/adapter';
import { buildFixtures, CONFLICT_REASON_TEXT } from './fixtures';

describe('scheduler playground fixtures', () => {
  const fx = buildFixtures();
  const resources = toSchedulerResources(fx.staff, fx.positions);
  const widget = fx.shifts.map((s) => toSchedulerShift(s, { conflictReasons: fx.conflictReasons }));

  it('is deterministic', () => {
    expect(buildFixtures().shifts).toEqual(fx.shifts);
  });

  it('has about 60 people (ACTIVE only) and about 200 shifts', () => {
    expect(resources).toHaveLength(60);
    expect(fx.shifts.length).toBeGreaterThanOrEqual(180);
    expect(fx.shifts.length).toBeLessThanOrEqual(220);
  });

  it('every assigned shift points at an ACTIVE resource', () => {
    const ids = new Set(resources.map((r) => r.id));
    for (const s of widget) {
      if (s.resourceId !== null) expect(ids.has(s.resourceId)).toBe(true);
    }
  });

  it('covers every tone the widget has', () => {
    const tones = new Set<string>(widget.map((s) => s.tone));
    for (const tone of ['default', 'gig', 'open', 'draft', 'conflict', 'cancelled']) {
      expect(tones.has(tone), tone).toBe(true);
    }
  });

  it('includes overnight shifts that end after midnight', () => {
    const overnight = fx.shifts.filter((s) => s.startAt.endsWith('T22:00:00.000Z') && s.endAt.endsWith('T06:00:00.000Z'));
    expect(overnight.length).toBeGreaterThan(0);
  });

  it('has exactly one conflict with its reason text', () => {
    const conflicts = widget.filter((s) => s.tone === 'conflict');
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.meta?.conflictReason).toBe(CONFLICT_REASON_TEXT);
  });
});
