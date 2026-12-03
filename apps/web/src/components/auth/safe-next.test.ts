import { describe, expect, it } from 'vitest';
import { safeNext } from './safe-next';

describe('safeNext', () => {
  it.each([
    [undefined, '/'],
    ['', '/'],
    ['/me', '/me'],
    ['/me?x=1', '/me?x=1'],
    ['//evil.com', '/'],
    ['/\\evil.com', '/'],
    ['https://evil.com', '/'],
    ['javascript:alert(1)', '/'],
    ['/\t/evil.com', '/'],
    ['/me\\x', '/'],
    [['/a', '/b'], '/'],
    [42, '/'],
    [null, '/'],
  ])('safeNext(%j) → %s', (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });
});
