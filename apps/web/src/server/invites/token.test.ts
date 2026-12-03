import { describe, expect, it } from 'vitest';
import { hashInviteToken, invitePath, isWellFormedInviteToken, newInviteToken } from './token';

describe('invite tokens', () => {
  it('generates unique well-formed tokens whose hash matches', () => {
    const a = newInviteToken();
    const b = newInviteToken();
    expect(a.token).not.toBe(b.token);
    expect(isWellFormedInviteToken(a.token)).toBe(true);
    expect(a.tokenHash).toBe(hashInviteToken(a.token));
    expect(a.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(invitePath(a.token)).toBe(`/join/${a.token}`);
  });
  it.each([undefined, '', 'short', 'x'.repeat(44), `${'a'.repeat(42)}=`, 42])('rejects %s', (v) => {
    expect(isWellFormedInviteToken(v)).toBe(false);
  });
});
