import { describe, expect, it } from 'vitest';
import { shouldHideDevPlayground } from './guard';

describe('shouldHideDevPlayground', () => {
  it('hides the playground in production', () => {
    expect(shouldHideDevPlayground('production')).toBe(true);
  });

  it('shows it in development and test', () => {
    expect(shouldHideDevPlayground('development')).toBe(false);
    expect(shouldHideDevPlayground('test')).toBe(false);
    expect(shouldHideDevPlayground(undefined)).toBe(false);
  });
});
