// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canAnimateDetail, DETAIL_VT_ATTR, runDetailTransition } from './view-transition';

type Update = () => void | Promise<void>;

/** Installs a fake document.startViewTransition that runs the update at once and resolves its promises. */
function installStart(overrides: Partial<{ ready: Promise<unknown> }> = {}) {
  const seen: (string | null)[] = [];
  const start = vi.fn((update: Update) => {
    seen.push(document.documentElement.getAttribute(DETAIL_VT_ATTR));
    const done = Promise.resolve(update());
    return { ready: overrides.ready ?? done, finished: done, updateCallbackDone: done };
  });
  Object.defineProperty(document, 'startViewTransition', { configurable: true, writable: true, value: start });
  return { start, seen };
}

function setReducedMotion(reduce: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({ matches: reduce && query.includes('reduce'), media: query }),
  });
}

afterEach(() => {
  delete (document as { startViewTransition?: unknown }).startViewTransition;
  delete (window as { matchMedia?: unknown }).matchMedia;
  document.documentElement.removeAttribute(DETAIL_VT_ATTR);
  vi.restoreAllMocks();
});

describe('runDetailTransition (T1811)', () => {
  it('without document.startViewTransition: runs the update at once, sets no attribute, throws nothing', () => {
    const update = vi.fn();
    expect(canAnimateDetail()).toBe(false);
    expect(() => runDetailTransition('next', update)).not.toThrow();
    expect(update).toHaveBeenCalledTimes(1);
    expect(document.documentElement.hasAttribute(DETAIL_VT_ATTR)).toBe(false);
  });

  it('with support: runs the update inside a view transition, with the direction on <html> until it finishes', async () => {
    const { start, seen } = installStart();
    const update = vi.fn();
    expect(canAnimateDetail()).toBe(true);
    runDetailTransition('next', update);
    expect(start).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(['next']);
    await vi.waitFor(() => expect(document.documentElement.hasAttribute(DETAIL_VT_ATTR)).toBe(false));

    runDetailTransition('previous', vi.fn());
    runDetailTransition('open', vi.fn());
    runDetailTransition('close', vi.fn());
    expect(seen).toEqual(['next', 'previous', 'open', 'close']);
  });

  it('reduced motion: no view transition, same end state', () => {
    const { start } = installStart();
    setReducedMotion(true);
    const update = vi.fn();
    expect(canAnimateDetail()).toBe(false);
    runDetailTransition('next', update);
    expect(start).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
    expect(document.documentElement.hasAttribute(DETAIL_VT_ATTR)).toBe(false);
  });

  it('a skipped transition (ready rejects) is not an error and still clears the attribute', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const skipped = Promise.reject(new DOMException('Skipped', 'AbortError'));
    installStart({ ready: skipped });
    const update = vi.fn();
    runDetailTransition('next', update);
    expect(update).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(document.documentElement.hasAttribute(DETAIL_VT_ATTR)).toBe(false));
    expect(errors).not.toHaveBeenCalled();
  });

  it('if startViewTransition throws, the update still runs and the attribute is cleared', () => {
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      writable: true,
      value: () => {
        throw new TypeError('not allowed');
      },
    });
    const update = vi.fn();
    runDetailTransition('open', update);
    expect(update).toHaveBeenCalledTimes(1);
    expect(document.documentElement.hasAttribute(DETAIL_VT_ATTR)).toBe(false);
  });

  it('a newer transition keeps its attribute when an older one finishes', async () => {
    let finishFirst: () => void = () => undefined;
    const start = vi.fn((update: Update) => {
      void update();
      const finished =
        start.mock.calls.length === 1 ? new Promise<void>((resolve) => (finishFirst = resolve)) : new Promise<void>(() => undefined);
      return { ready: Promise.resolve(), finished, updateCallbackDone: Promise.resolve() };
    });
    Object.defineProperty(document, 'startViewTransition', { configurable: true, writable: true, value: start });
    runDetailTransition('next', vi.fn());
    runDetailTransition('previous', vi.fn());
    finishFirst();
    await Promise.resolve();
    await Promise.resolve();
    expect(document.documentElement.getAttribute(DETAIL_VT_ATTR)).toBe('previous');
  });
});
