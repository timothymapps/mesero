import { describe, expect, it } from 'vitest';
import { formatHours } from './format';
import { buildHoursRows } from './rows';

describe('formatHours', () => {
  it('formats whole and partial hours', () => {
    expect(formatHours(0)).toBe('0 h');
    expect(formatHours(90)).toBe('1 h 30 min');
    expect(formatHours(1950)).toBe('32 h 30 min');
    expect(formatHours(60)).toBe('1 h');
    expect(formatHours(45)).toBe('0 h 45 min');
  });
});

describe('buildHoursRows', () => {
  it('sums minutes per staff, adds active staff at 0 h, and names unknown ids', () => {
    const rows = buildHoursRows(
      [
        { staffId: 's-ana', scheduledMinutes: 600 },
        { staffId: 's-ana', scheduledMinutes: 90 },
        { staffId: 's-gone', scheduledMinutes: 120 },
      ],
      [
        { staffId: 's-ana', displayName: 'Ana', status: 'ACTIVE' },
        { staffId: 's-luis', displayName: 'Luis', status: 'ACTIVE' },
        { staffId: 's-old', displayName: 'Pedro', status: 'ENDED' },
      ],
      'Sin nombre',
    );
    expect(rows).toEqual([
      { staffId: 's-ana', name: 'Ana', minutes: 690 },
      { staffId: 's-luis', name: 'Luis', minutes: 0 },
      { staffId: 's-gone', name: 'Sin nombre', minutes: 120 },
    ]);
  });
});
