import { describe, expect, it } from 'vitest';
import { missingCommonPositions } from './rules';

describe('missingCommonPositions', () => {
  it('returns all four common positions for an empty restaurant', () => {
    expect(missingCommonPositions([]).map((p) => p.code)).toEqual(['SERVER', 'BARTENDER', 'COOK', 'HOST']);
  });

  it('matches on code and name, so a custom name for the same code is still missing', () => {
    const missing = missingCommonPositions([{ code: 'SERVER', name: 'Salón' }]);
    expect(missing.map((p) => p.code)).toContain('SERVER');
  });
});
