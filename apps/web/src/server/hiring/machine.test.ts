import { describe, expect, it } from 'vitest';
import { canTransition, EDGES, statusAfterInvite, type Actor } from './machine';

const STATUSES = ['INVITED', 'PENDING', 'ACTIVE', 'ENDED', 'REJECTED'] as const;
const ACTORS: Actor[] = ['OWNER', 'SELF'];
const LEGAL = new Set(['INVITED>PENDING:SELF', 'PENDING>ACTIVE:OWNER', 'PENDING>REJECTED:OWNER', 'ACTIVE>ENDED:OWNER', 'ENDED>ACTIVE:OWNER']);

describe('membership transition table (Appendix D)', () => {
  it('has exactly the five documented edges', () => {
    expect(new Set(EDGES.map((e) => `${e.from}>${e.to}:${e.actor}`))).toEqual(LEGAL);
  });

  // Every (from, to, actor) combination: 5 × 5 × 2 = 50 cases.
  const cases = STATUSES.flatMap((from) => STATUSES.flatMap((to) => ACTORS.map((actor) => [from, to, actor] as const)));
  it.each(cases)('%s → %s by %s', (from, to, actor) => {
    expect(canTransition(from, to, actor)).toBe(LEGAL.has(`${from}>${to}:${actor}`));
  });

  it.each([
    [null, 'PENDING'],
    ['INVITED', 'PENDING'],
    ['PENDING', 'PENDING'],
    ['ENDED', 'PENDING'],
    ['REJECTED', 'PENDING'],
    ['ACTIVE', 'ALREADY_MEMBER'],
  ] as const)('invite acceptance from %s → %s', (from, expected) => {
    expect(statusAfterInvite(from)).toBe(expected);
  });
});
