// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelMotion, playFlip, prefersReducedMotion, snapshotPositions } from './flip';

// jsdom has no layout and no Web Animations API: rects come from `data-x` on each element, and animate is a spy.
function stubMatchMedia(reduce: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: reduce && query.includes('prefers-reduced-motion: reduce'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      onchange: null,
      dispatchEvent: () => false,
    }),
  });
}

function mockLayout(origin: HTMLElement) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const x = this === origin ? 0 : Number((this as HTMLElement).dataset.x ?? 0);
    const rect = { x, y: 0, left: x, top: 0, width: 10, height: 10, right: x + 10, bottom: 10 };
    return { ...rect, toJSON: () => rect } as DOMRect;
  });
}

let animate: ReturnType<typeof vi.fn>;
let origin: HTMLElement;

beforeEach(() => {
  stubMatchMedia(false);
  animate = vi.fn(() => ({ cancel: vi.fn() }));
  Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, writable: true, value: animate });
  origin = document.createElement('div');
  document.body.append(origin);
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
  delete (window as { matchMedia?: unknown }).matchMedia;
});

function card(key: string, x: number): HTMLElement {
  const el = document.createElement('button');
  el.setAttribute('data-key', key);
  el.dataset.x = String(x);
  el.className = 'msu-shift';
  origin.append(el);
  return el;
}

describe('prefersReducedMotion', () => {
  it('is true only when the visitor asks for reduced motion', () => {
    stubMatchMedia(true);
    expect(prefersReducedMotion()).toBe(true);
    stubMatchMedia(false);
    expect(prefersReducedMotion()).toBe(false);
  });

  it('is false when matchMedia is missing', () => {
    delete (window as { matchMedia?: unknown }).matchMedia;
    expect(prefersReducedMotion()).toBe(false);
  });
});

describe('playFlip (FLIP)', () => {
  it('animates a moved element from its old offset to its new one', () => {
    mockLayout(origin);
    const el = card('a', 100);
    const before = snapshotPositions(origin, '.msu-shift[data-key]', 'data-key');
    expect(before.get('a')).toEqual({ x: 100, y: 0 });

    el.dataset.x = '300';
    expect(playFlip(origin, before, '.msu-shift[data-key]', 'data-key')).toBe(1);
    expect(animate).toHaveBeenCalledTimes(1);
    const [frames, options] = animate.mock.calls[0] as [Keyframe[], KeyframeAnimationOptions];
    expect(frames[0]).toEqual({ transform: 'translate(-200px, 0px)' });
    expect(frames[1]).toEqual({ transform: 'translate(0, 0)' });
    expect(options.duration).toBe(200);
  });

  it('does not animate an element that did not move, or one not in the snapshot', () => {
    mockLayout(origin);
    card('still', 50);
    const before = snapshotPositions(origin, '.msu-shift[data-key]', 'data-key');
    card('new', 70);
    expect(playFlip(origin, before, '.msu-shift[data-key]', 'data-key')).toBe(0);
    expect(animate).not.toHaveBeenCalled();
  });

  it('does nothing while a drag is active (skip)', () => {
    mockLayout(origin);
    const el = card('a', 100);
    const before = snapshotPositions(origin, '.msu-shift[data-key]', 'data-key');
    el.dataset.x = '300';
    expect(playFlip(origin, before, '.msu-shift[data-key]', 'data-key', { skip: true })).toBe(0);
    expect(animate).not.toHaveBeenCalled();
  });

  it('does nothing under reduced motion', () => {
    stubMatchMedia(true);
    mockLayout(origin);
    const el = card('a', 100);
    const before = snapshotPositions(origin, '.msu-shift[data-key]', 'data-key');
    el.dataset.x = '300';
    expect(playFlip(origin, before, '.msu-shift[data-key]', 'data-key')).toBe(0);
    expect(animate).not.toHaveBeenCalled();
  });

  it('does nothing without the Web Animations API', () => {
    mockLayout(origin);
    const el = card('a', 100);
    const before = snapshotPositions(origin, '.msu-shift[data-key]', 'data-key');
    el.dataset.x = '300';
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
    expect(playFlip(origin, before, '.msu-shift[data-key]', 'data-key')).toBe(0);
  });
});

describe('cancelMotion', () => {
  it('cancels running animations inside the origin', () => {
    const cancel = vi.fn();
    (origin as unknown as { getAnimations: () => unknown[] }).getAnimations = () => [{ cancel }, { cancel }];
    cancelMotion(origin);
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it('is a no-op without getAnimations', () => {
    expect(() => cancelMotion(origin)).not.toThrow();
  });
});
