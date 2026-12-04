import { describe, expect, it } from 'vitest';
import { resolveDestination } from './destination';

describe('resolveDestination (T1202)', () => {
  it('an explicit next wins over any hint', () => {
    expect(resolveDestination('/me', 'restaurants', '/')).toBe('/me');
    expect(resolveDestination('/', 'gigs', '/')).toBe('/');
  });

  it('a hint maps to its page when there is no explicit next', () => {
    expect(resolveDestination(null, 'gigs', '/')).toBe('/gigs');
    expect(resolveDestination(null, 'restaurants', '/')).toBe('/restaurants');
  });

  it('falls back to the page default with no hint', () => {
    expect(resolveDestination(null, null, '/')).toBe('/');
  });
});
