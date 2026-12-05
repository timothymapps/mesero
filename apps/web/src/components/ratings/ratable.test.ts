import type { MatchDto } from '@mesero/contracts';
import { describe, expect, it } from 'vitest';
import { ratableMatches } from './ratable';

const m = (id: string, status: MatchDto['status']) => ({ id, status }) as MatchDto;

describe('ratableMatches (worker rating page)', () => {
  it('keeps completed and paid matches, drops the rest', () => {
    const out = ratableMatches([m('a', 'CONFIRMED'), m('b', 'COMPLETED'), m('c', 'PAID'), m('d', 'FAILED')]);
    expect(out?.map((x) => x.id)).toEqual(['b', 'c']);
  });
  it('passes through an unavailable read', () => {
    expect(ratableMatches(null)).toBeNull();
  });
});
