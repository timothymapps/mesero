import { describe, expect, it } from 'vitest';
import { inboxHref } from './inbox';

describe('inboxHref (T1822): only same-origin paths become links', () => {
  it('keeps app paths', () => {
    expect(inboxHref('/me/shifts')).toBe('/me/shifts');
    expect(inboxHref('/offers/r1?shift=s1')).toBe('/offers/r1?shift=s1');
  });

  it('drops everything else', () => {
    for (const url of [null, '', 'me/shifts', 'https://evil.example/', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '/a://b', '/a\nb']) {
      expect(inboxHref(url)).toBeNull();
    }
  });
});
