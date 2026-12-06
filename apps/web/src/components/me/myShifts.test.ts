// T1504: Mis turnos lists only the person's published shifts (no drafts, no one else's).
import { describe, expect, it } from 'vitest';
import { visibleMyShifts } from './myShifts';

const ME = 'u-me';

describe('visibleMyShifts', () => {
  it('hides drafts and other people\'s shifts; keeps published and assigned ones', () => {
    const list = [
      { id: 'draft', userId: ME, status: 'DRAFT' },
      { id: 'pub', userId: ME, status: 'PUBLISHED' },
      { id: 'asg', userId: ME, status: 'ASSIGNED' },
      { id: 'other', userId: 'u-other', status: 'ASSIGNED' },
      { id: 'open', userId: null, status: 'PUBLISHED' },
    ];
    expect(visibleMyShifts(list, ME).map((s) => s.id)).toEqual(['pub', 'asg']);
  });
});
