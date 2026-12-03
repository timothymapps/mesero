import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FEED_TOKEN_PATTERN, generateFeedToken, hashFeedToken } from './token';

describe('feed tokens', () => {
  it('generates 32 random bytes as 43 base64url characters, unique per call', () => {
    const a = generateFeedToken();
    const b = generateFeedToken();
    expect(a).toMatch(FEED_TOKEN_PATTERN);
    expect(a).toHaveLength(43);
    expect(a).not.toBe(b);
  });

  it('hashes with HMAC-SHA256 keyed by the pepper, as 64 hex characters', () => {
    const token = generateFeedToken();
    const hash = hashFeedToken(token, 'pepper-a');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(createHmac('sha256', 'pepper-a').update(token).digest('hex'));
    expect(hash).not.toBe(token);
    expect(hashFeedToken(token, 'pepper-b')).not.toBe(hash);
  });

  it('refuses to hash without a pepper', () => {
    expect(() => hashFeedToken('x', undefined)).toThrow(/FEED_TOKEN_PEPPER/);
    expect(() => hashFeedToken('x', '')).toThrow(/FEED_TOKEN_PEPPER/);
  });

  it('pattern accepts exactly 43 base64url characters', () => {
    expect(FEED_TOKEN_PATTERN.test('a'.repeat(43))).toBe(true);
    expect(FEED_TOKEN_PATTERN.test('a'.repeat(42))).toBe(false);
    expect(FEED_TOKEN_PATTERN.test('a'.repeat(44))).toBe(false);
    expect(FEED_TOKEN_PATTERN.test(`${'a'.repeat(42)}+`)).toBe(false);
    expect(FEED_TOKEN_PATTERN.test(`${'a'.repeat(42)}.`)).toBe(false);
  });
});
