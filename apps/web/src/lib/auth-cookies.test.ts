import { describe, expect, it } from 'vitest';
import { isProtectedPath } from './auth-cookies';

describe('isProtectedPath', () => {
  it.each(['/restaurants', '/restaurants/abc/settings', '/team/r1', '/join', '/join/tok123', '/billing'])('%s is protected', (p) => {
    expect(isProtectedPath(p)).toBe(true);
  });
  it.each(['/', '/login', '/about', '/joint', '/r/la-placita', '/api/auth/get-session', '/teams'])('%s is public', (p) => {
    expect(isProtectedPath(p)).toBe(false);
  });
});
