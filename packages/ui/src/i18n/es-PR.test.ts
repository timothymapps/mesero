import { describe, expect, it } from 'vitest';
import { esPR } from './es-PR';

function findEmptyStrings(node: unknown, path: string, out: string[]): string[] {
  if (typeof node === 'string') {
    if (node.trim() === '') out.push(path);
    return out;
  }
  if (node !== null && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      findEmptyStrings(value, path ? `${path}.${key}` : key, out);
    }
  }
  return out;
}

describe('esPR dictionary', () => {
  it('has no empty strings', () => {
    expect(findEmptyStrings(esPR, '', [])).toEqual([]);
  });

  it('exposes the top-level sections the public shell uses', () => {
    expect(Object.keys(esPR).sort()).toEqual(
      ['about', 'auth', 'billing', 'common', 'earnings', 'errors', 'footer', 'gigs', 'home', 'legal', 'me', 'nav', 'notifications', 'offers', 'owner', 'payments', 'payouts', 'publicRestaurant', 'ratings', 'recommend', 'team'].sort(),
    );
  });
});
