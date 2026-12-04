import { describe, expect, it } from 'vitest';
import { esPR } from '@mesero/ui/i18n';
import { ratingsFailure } from './messages';

const C = esPR.ratings.errors;

describe('ratingsFailure', () => {
  it('uses the action-specific message for its code, then VALIDATION, then the generic one', () => {
    expect(ratingsFailure('CONFLICT', { CONFLICT: C.conflict })).toBe(C.conflict);
    expect(ratingsFailure('CONFLICT')).toBe(C.generic);
    expect(ratingsFailure('VALIDATION')).toBe(C.invalid);
    expect(ratingsFailure('INTERNAL')).toBe(C.generic);
    expect(ratingsFailure(null, { CONFLICT: C.conflict })).toBe(C.generic);
  });
});
