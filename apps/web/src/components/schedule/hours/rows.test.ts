import { describe, expect, it } from 'vitest';
import { buildHoursRows, namesFromShifts } from './rows';

const staff = [
  { staffId: 'p1', displayName: 'Ana Rivera', status: 'ACTIVE' },
  { staffId: 'p2', displayName: 'Luis Cruz', status: 'ENDED' },
];

describe('hours rows', () => {
  it('lists staff with hours and every active member at 0 h; unknown ids get the fallback name', () => {
    const rows = buildHoursRows([{ staffId: 'p2', scheduledMinutes: 60 }, { staffId: 'x', scheduledMinutes: 30 }], staff, 'Persona sin nombre');
    expect(rows).toEqual([
      { staffId: 'p1', name: 'Ana Rivera', minutes: 0 },
      { staffId: 'p2', name: 'Luis Cruz', minutes: 60 },
      { staffId: 'x', name: 'Persona sin nombre', minutes: 30 },
    ]);
  });

  it('T1300: a gig worker shows with the name from their shift, not "Persona sin nombre", and only with hours', () => {
    const shifts = [
      { staffId: 'g1', staffName: 'Sofía T.' },
      { staffId: 'g2', staffName: 'Carlos M.' },
      { staffId: 'p1', staffName: 'Ana Rivera' },
      { staffId: null, staffName: null },
    ];
    const names = [...staff, ...namesFromShifts(shifts, staff)];
    expect(namesFromShifts(shifts, staff).map((n) => n.staffId)).toEqual(['g1', 'g2']);
    const rows = buildHoursRows([{ staffId: 'g1', scheduledMinutes: 285 }], names, 'Persona sin nombre');
    expect(rows).toEqual([
      { staffId: 'p1', name: 'Ana Rivera', minutes: 0 },
      { staffId: 'g1', name: 'Sofía T.', minutes: 285 },
    ]);
  });
});
