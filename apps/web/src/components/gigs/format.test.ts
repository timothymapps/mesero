import { describe, expect, it } from 'vitest';
import { formatTime, plainSpaces } from './format';

const NBSP = String.fromCharCode(0x00a0);
const NNBSP = String.fromCharCode(0x202f);

describe('plainSpaces (server and browser render identical text)', () => {
  it('replaces no-break and narrow no-break spaces with plain spaces', () => {
    expect(plainSpaces(`4:45${NNBSP}p.${NBSP}m.`)).toBe('4:45 p. m.');
    const out = formatTime('2026-12-05T20:45:00Z');
    expect(out.includes(NBSP) || out.includes(NNBSP)).toBe(false);
  });
});
