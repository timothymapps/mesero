// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMediaQuery } from './useMediaQuery';

interface FakeMql {
  matches: boolean;
  media: string;
  listeners: Set<(e: { matches: boolean }) => void>;
  addEventListener(type: string, fn: (e: { matches: boolean }) => void): void;
  removeEventListener(type: string, fn: (e: { matches: boolean }) => void): void;
}

let mqls: FakeMql[] = [];

beforeEach(() => {
  mqls = [];
  window.matchMedia = vi.fn((query: string) => {
    const mql: FakeMql = {
      matches: false,
      media: query,
      listeners: new Set(),
      addEventListener: (_t, fn) => mql.listeners.add(fn),
      removeEventListener: (_t, fn) => mql.listeners.delete(fn),
    };
    mqls.push(mql);
    return mql;
  }) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'matchMedia');
});

describe('useMediaQuery', () => {
  it('reads the initial match and follows change events', () => {
    const { result } = renderHook(() => useMediaQuery('(max-width: 767px)'));
    const mql = mqls[0]!;
    expect(mql.media).toBe('(max-width: 767px)');
    expect(result.current).toBe(false);

    act(() => {
      mql.matches = true;
      mql.listeners.forEach((fn) => fn({ matches: true }));
    });
    expect(result.current).toBe(true);

    act(() => {
      mql.matches = false;
      mql.listeners.forEach((fn) => fn({ matches: false }));
    });
    expect(result.current).toBe(false);
  });

  it('removes its listener on unmount', () => {
    const { unmount } = renderHook(() => useMediaQuery('(max-width: 767px)'));
    expect(mqls[0]!.listeners.size).toBe(1);
    unmount();
    expect(mqls[0]!.listeners.size).toBe(0);
  });

  it('returns false when matchMedia is absent', () => {
    Reflect.deleteProperty(window, 'matchMedia');
    const { result } = renderHook(() => useMediaQuery('(max-width: 767px)'));
    expect(result.current).toBe(false);
  });
});
