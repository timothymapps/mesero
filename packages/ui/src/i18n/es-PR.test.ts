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
      ['about', 'auth', 'billing', 'common', 'earnings', 'errors', 'footer', 'gigFromShift', 'gigs', 'home', 'legal', 'location', 'me', 'myGigs', 'nav', 'notifications', 'offers', 'owner', 'payments', 'payouts', 'publicRestaurant', 'ratings', 'recommend', 'requests', 'team'].sort(),
    );
  });

  it('labels the 15 cuisine types of T1700 in es-PR (keys match CuisineType in @mesero/contracts)', () => {
    expect(Object.keys(esPR.common.cuisine.types)).toEqual([
      'CRIOLLA', 'TIPICA', 'ASIATICA', 'ITALIANA', 'MEXICANA', 'MARISCOS', 'PARRILLA', 'AMERICANA', 'MEDITERRANEA',
      'VEGETARIANA', 'PANADERIA', 'DESAYUNOS', 'BAR', 'ELEGANTE', 'FUSION',
    ]);
    expect(esPR.common.cuisine.types.CRIOLLA).toBe('Comida criolla');
    expect(esPR.common.cuisine.types.AMERICANA).toBe('Americana / comida rápida');
  });
});
