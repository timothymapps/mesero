// @vitest-environment jsdom
// Pointer gestures through dnd-kit, simulated with fireEvent on the rendered elements. jsdom has no layout, so
// getBoundingClientRect is mocked: the track is 700 px wide, each row is 40 px tall (in DOM order), and the
// left edge is 0. At 700 px for 7 days (20 h each) one pixel is 12 minutes on the week grid.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Scheduler } from '../Scheduler';
import type { SchedulerProps, SchedulerShift } from '../types';

const TZ = 'America/Puerto_Rico';
const ROW_H = 40;
const TRACK_W = 700;

// Local wall-clock time in the restaurant zone as UTC ISO (PR is UTC-4).
const loc = (date: string, hhmm: string) => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = hhmm.split(':').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, d, hh + 4, mm)).toISOString();
};

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const rows = [...document.querySelectorAll('[data-row]')];
    const row = this.closest('[data-row]');
    const index = row ? rows.indexOf(row) : -1;
    const top = index >= 0 ? index * ROW_H : 0;
    const rect = { x: 0, y: top, left: 0, top, width: TRACK_W, height: ROW_H, right: TRACK_W, bottom: top + ROW_H };
    return { ...rect, toJSON: () => rect } as DOMRect;
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const noop = async () => undefined;
const monday10to14: SchedulerShift = {
  id: 's1',
  resourceId: 'p0',
  start: loc('2027-03-01', '10:00'),
  end: loc('2027-03-01', '14:00'),
  label: 'Mesero',
  tone: 'default',
  version: 3,
};

function setup(over: Partial<SchedulerProps> = {}) {
  const props: SchedulerProps = {
    timezone: TZ,
    view: 'week',
    date: '2027-03-04',
    resources: [
      { id: 'p0', label: 'Ana' },
      { id: 'p1', label: 'Beto' },
    ],
    shifts: [monday10to14],
    onCreate: vi.fn(noop),
    onMove: vi.fn(noop),
    onResize: vi.fn(noop),
    onSelect: vi.fn(),
    ...over,
  };
  const utils = render(<Scheduler {...props} />);
  return { ...utils, props };
}

// Row centres (y) in the mocked layout: open row 0..40, Ana 40..80, Beto 80..120.
const Y = { open: 20, ana: 60, beto: 100 };

/**
 * A press at `from` on `el`, a move past the 4 px activation distance, a move to `to`, and a release.
 * dnd-kit starts the drag on the first move past the threshold without applying that move's delta, so a
 * second move is needed for the delta to reach the drop (browsers send many moves; the test sends two).
 */
function gesture(el: Element, from: { x: number; y: number }, to: { x: number; y: number }) {
  const init = { button: 0, isPrimary: true, pointerId: 1, pointerType: 'mouse' };
  fireEvent.pointerDown(el, { ...init, clientX: from.x, clientY: from.y });
  fireEvent.pointerMove(el, { ...init, clientX: from.x + 8, clientY: from.y });
  fireEvent.pointerMove(el, { ...init, clientX: to.x, clientY: to.y });
  fireEvent.pointerUp(el, { ...init, clientX: to.x, clientY: to.y });
}

const shiftEl = (id: string) => document.querySelector(`[data-shift="${id}"]`) as HTMLElement;

describe('drag to move', () => {
  it('moves a shift in time (same row): +50 px is +600 min, snapped, duration kept', async () => {
    const { props } = setup();
    gesture(shiftEl('s1'), { x: 100, y: Y.ana }, { x: 150, y: Y.ana });
    await waitFor(() => expect(props.onMove).toHaveBeenCalledTimes(1));
    expect(props.onMove).toHaveBeenCalledWith({
      id: 's1',
      version: 3,
      resourceId: 'p0',
      start: loc('2027-03-01', '20:00'),
      end: loc('2027-03-02', '00:00'),
    });
  });

  it('moves a shift to another row (another person)', async () => {
    const { props } = setup();
    gesture(shiftEl('s1'), { x: 100, y: Y.ana }, { x: 100, y: Y.beto });
    await waitFor(() => expect(props.onMove).toHaveBeenCalledTimes(1));
    expect(props.onMove).toHaveBeenCalledWith(expect.objectContaining({ id: 's1', resourceId: 'p1', start: monday10to14.start, end: monday10to14.end }));
  });

  it('moves an assigned shift onto the open row: resourceId null (unassign)', async () => {
    const { props } = setup();
    gesture(shiftEl('s1'), { x: 100, y: Y.ana }, { x: 100, y: Y.open });
    await waitFor(() => expect(props.onMove).toHaveBeenCalledTimes(1));
    expect(props.onMove).toHaveBeenCalledWith(expect.objectContaining({ resourceId: null }));
  });

  it('moves an open shift onto a person: assigns it', async () => {
    const open: SchedulerShift = { ...monday10to14, id: 'o1', resourceId: null, tone: 'open' };
    const { props } = setup({ shifts: [open] });
    gesture(shiftEl('o1'), { x: 100, y: Y.open }, { x: 100, y: Y.beto });
    await waitFor(() => expect(props.onMove).toHaveBeenCalledTimes(1));
    expect(props.onMove).toHaveBeenCalledWith(expect.objectContaining({ id: 'o1', resourceId: 'p1' }));
  });

  it('shows the move at once (optimistic), with aria-busy while the host is working', async () => {
    let finish!: () => void;
    const { props } = setup({ onMove: vi.fn(() => new Promise<void>((r) => (finish = r))) });
    gesture(shiftEl('s1'), { x: 100, y: Y.ana }, { x: 150, y: Y.ana });
    await waitFor(() => expect(props.onMove).toHaveBeenCalled());
    const moved = screen.getByRole('button', { name: 'Mesero, lun 20:00–00:00, Ana, default'.replace(', default', '') });
    expect(moved).toHaveAttribute('aria-busy', 'true');
    finish();
    await waitFor(() => expect(shiftEl('s1')).not.toHaveAttribute('aria-busy'));
  });

  it('rolls back to the original position when onMove rejects', async () => {
    const { props } = setup({ onMove: vi.fn(() => Promise.reject(new Error('ocupado'))) });
    gesture(shiftEl('s1'), { x: 100, y: Y.ana }, { x: 150, y: Y.ana });
    await waitFor(() => expect(props.onMove).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(shiftEl('s1')).not.toHaveAttribute('aria-busy'));
    expect(screen.getByRole('button', { name: 'Mesero, lun 10:00–14:00, Ana' })).toBe(shiftEl('s1'));
    expect(parseFloat(shiftEl('s1').style.left)).toBeCloseTo(((0 + 4 / 20) / 7) * 100, 3);
  });

  // T1815: a drag sent as one move (a browser agent, a quick flick) starts the drag on that move, which dnd-kit does
  // not apply; the drop must still use where the pointer was released.
  function jump(el: Element, from: { x: number; y: number }, to: { x: number; y: number }) {
    const init = { button: 0, isPrimary: true, pointerId: 1, pointerType: 'mouse' };
    fireEvent.pointerDown(el, { ...init, clientX: from.x, clientY: from.y });
    fireEvent.pointerMove(el, { ...init, clientX: to.x, clientY: to.y });
    fireEvent.pointerUp(el, { ...init, clientX: to.x, clientY: to.y });
  }

  it('T1815: a one-move drag onto another row moves the shift to that person', async () => {
    const { props } = setup();
    jump(shiftEl('s1'), { x: 100, y: Y.ana }, { x: 100, y: Y.beto });
    await waitFor(() => expect(props.onMove).toHaveBeenCalledTimes(1));
    expect(props.onMove).toHaveBeenCalledWith(
      expect.objectContaining({ id: 's1', resourceId: 'p1', start: monday10to14.start, end: monday10to14.end }),
    );
  });

  it('T1815: a one-move drag onto the open row unassigns, and an open shift onto a person assigns', async () => {
    const open: SchedulerShift = { ...monday10to14, id: 'o1', resourceId: null, tone: 'open' };
    const { props } = setup({ shifts: [monday10to14, open] });
    jump(shiftEl('s1'), { x: 100, y: Y.ana }, { x: 100, y: Y.open });
    await waitFor(() => expect(props.onMove).toHaveBeenCalledTimes(1));
    expect(props.onMove).toHaveBeenLastCalledWith(expect.objectContaining({ id: 's1', resourceId: null }));
    jump(shiftEl('o1'), { x: 100, y: Y.open }, { x: 100, y: Y.beto });
    await waitFor(() => expect(props.onMove).toHaveBeenCalledTimes(2));
    expect(props.onMove).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'o1', resourceId: 'p1' }));
  });

  it('T1815: a one-move drag in time uses the release point: +50 px is +600 min', async () => {
    const { props } = setup();
    jump(shiftEl('s1'), { x: 100, y: Y.ana }, { x: 150, y: Y.ana });
    await waitFor(() => expect(props.onMove).toHaveBeenCalledTimes(1));
    expect(props.onMove).toHaveBeenCalledWith(
      expect.objectContaining({ resourceId: 'p0', start: loc('2027-03-01', '20:00'), end: loc('2027-03-02', '00:00') }),
    );
  });

  it('T1815: a release that comes before React renders the drag start still drops on the row under the pointer', async () => {
    const { props } = setup();
    const el = shiftEl('s1');
    // Native events back to back, outside act(): no render runs between them, as with a quick mouse on a busy page.
    const fire = (type: string, x: number, y: number) =>
      el.dispatchEvent(
        new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, isPrimary: true, pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y }),
      );
    fire('pointerdown', 100, Y.ana);
    fire('pointermove', 108, Y.ana);
    fire('pointermove', 100, Y.beto);
    fire('pointerup', 100, Y.beto);
    await waitFor(() => expect(props.onMove).toHaveBeenCalledTimes(1));
    expect(props.onMove).toHaveBeenCalledWith(expect.objectContaining({ id: 's1', resourceId: 'p1', start: monday10to14.start }));
    expect(document.querySelector('.msu-scheduler')).not.toHaveAttribute('data-dragging');
  });

  it('T1815: a drop outside every row does nothing', async () => {
    const { props } = setup();
    jump(shiftEl('s1'), { x: 100, y: Y.ana }, { x: 100, y: 500 });
    await new Promise((r) => setTimeout(r, 20));
    expect(props.onMove).not.toHaveBeenCalled();
  });

  it('does not call the handler for a movement under the 4 px activation distance', async () => {
    const { props } = setup();
    const init = { button: 0, isPrimary: true, pointerId: 1, pointerType: 'mouse' };
    fireEvent.pointerDown(shiftEl('s1'), { ...init, clientX: 100, clientY: Y.ana });
    fireEvent.pointerMove(shiftEl('s1'), { ...init, clientX: 102, clientY: Y.ana });
    fireEvent.pointerUp(shiftEl('s1'), { ...init, clientX: 102, clientY: Y.ana });
    await new Promise((r) => setTimeout(r, 20));
    expect(props.onMove).not.toHaveBeenCalled();
  });
});

describe('resize', () => {
  it('resizes the end edge only, snapped: +30 px is +360 min', async () => {
    const { props } = setup();
    const handle = document.querySelector('[data-handle="end"]') as HTMLElement;
    gesture(handle, { x: 200, y: Y.ana }, { x: 230, y: Y.ana });
    await waitFor(() => expect(props.onResize).toHaveBeenCalledTimes(1));
    expect(props.onResize).toHaveBeenCalledWith({ id: 's1', version: 3, start: monday10to14.start, end: loc('2027-03-01', '20:00') });
  });

  it('resizes the start edge only, never past one snap before the end', async () => {
    const { props } = setup();
    const handle = document.querySelector('[data-handle="start"]') as HTMLElement;
    gesture(handle, { x: 40, y: Y.ana }, { x: 700, y: Y.ana });
    await waitFor(() => expect(props.onResize).toHaveBeenCalledTimes(1));
    expect(props.onResize).toHaveBeenCalledWith({ id: 's1', version: 3, start: loc('2027-03-01', '13:45'), end: monday10to14.end });
  });

  it('rolls back a resize when onResize rejects', async () => {
    const { props } = setup({ onResize: vi.fn(() => Promise.reject(new Error('versión'))) });
    gesture(document.querySelector('[data-handle="end"]') as HTMLElement, { x: 200, y: Y.ana }, { x: 260, y: Y.ana });
    await waitFor(() => expect(props.onResize).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(shiftEl('s1')).not.toHaveAttribute('aria-busy'));
    expect(parseFloat(shiftEl('s1').style.width)).toBeCloseTo(((4 / 20) / 7) * 100, 3);
  });
});

describe('create', () => {
  it('creates on an empty track by dragging: 60 px to 90 px is 18:00 to 00:00', async () => {
    const { props } = setup();
    const layer = document.querySelector('[data-row="p0"] .msu-create-layer') as HTMLElement;
    gesture(layer, { x: 60, y: Y.ana }, { x: 90, y: Y.ana });
    await waitFor(() => expect(props.onCreate).toHaveBeenCalledTimes(1));
    expect(props.onCreate).toHaveBeenCalledWith({ resourceId: 'p0', start: loc('2027-03-01', '18:00'), end: loc('2027-03-02', '00:00') });
  });

  it('creates on the open row with resourceId null', async () => {
    const { props } = setup();
    const layer = document.querySelector('[data-row="__open__"] .msu-create-layer') as HTMLElement;
    gesture(layer, { x: 60, y: Y.open }, { x: 90, y: Y.open });
    await waitFor(() => expect(props.onCreate).toHaveBeenCalledTimes(1));
    expect(props.onCreate).toHaveBeenCalledWith(expect.objectContaining({ resourceId: null }));
  });

  it('a plain click on an empty track does nothing', async () => {
    const { props } = setup();
    const layer = document.querySelector('[data-row="p0"] .msu-create-layer') as HTMLElement;
    const init = { button: 0, isPrimary: true, pointerId: 1, pointerType: 'mouse' };
    fireEvent.pointerDown(layer, { ...init, clientX: 300, clientY: Y.ana });
    fireEvent.pointerUp(layer, { ...init, clientX: 300, clientY: Y.ana });
    fireEvent.click(layer, { clientX: 300, clientY: Y.ana });
    await new Promise((r) => setTimeout(r, 20));
    expect(props.onCreate).not.toHaveBeenCalled();
  });

  it('shows a draft ghost until the create promise settles', async () => {
    let finish!: () => void;
    const { props } = setup({ onCreate: vi.fn(() => new Promise<void>((r) => (finish = r))) });
    const layer = document.querySelector('[data-row="p0"] .msu-create-layer') as HTMLElement;
    gesture(layer, { x: 60, y: Y.ana }, { x: 90, y: Y.ana });
    await waitFor(() => expect(props.onCreate).toHaveBeenCalled());
    expect(document.querySelector('.msu-ghost')).toHaveTextContent('Nuevo turno');
    finish();
    await waitFor(() => expect(document.querySelector('.msu-ghost')).toBeNull());
  });
});

describe('read-only and busy', () => {
  it('a readOnly shift is not draggable and has no resize handles', async () => {
    const { props } = setup({ shifts: [{ ...monday10to14, readOnly: true }] });
    expect(document.querySelectorAll('[data-handle]')).toHaveLength(0);
    gesture(shiftEl('s1'), { x: 100, y: Y.ana }, { x: 200, y: Y.beto });
    await new Promise((r) => setTimeout(r, 20));
    expect(props.onMove).not.toHaveBeenCalled();
  });

  it('busy turns off drag, resize and create', async () => {
    const { props } = setup({ busy: true });
    expect(document.querySelectorAll('[data-handle]')).toHaveLength(0);
    gesture(shiftEl('s1'), { x: 100, y: Y.ana }, { x: 150, y: Y.ana });
    gesture(document.querySelector('[data-row="p1"] .msu-track') as HTMLElement, { x: 60, y: Y.beto }, { x: 90, y: Y.beto });
    await new Promise((r) => setTimeout(r, 20));
    expect(props.onMove).not.toHaveBeenCalled();
    expect(props.onCreate).not.toHaveBeenCalled();
  });
});

describe('motion (T1813)', () => {
  let animate: ReturnType<typeof vi.fn>;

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

  beforeEach(() => {
    stubMatchMedia(false);
    animate = vi.fn(() => ({ cancel: vi.fn() }));
    Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, writable: true, value: animate });
    // Shifts sit at their style.left (a percentage of the track), so a move shows up as a change of position.
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
      const row = this.closest('[data-row]');
      const index = row ? [...document.querySelectorAll('[data-row]')].indexOf(row) : -1;
      const top = index >= 0 ? index * ROW_H : 0;
      const pct = this.classList.contains('msu-shift') ? parseFloat((this as HTMLElement).style.left) : 0;
      const left = (pct / 100) * TRACK_W;
      const rect = { x: left, y: top, left, top, width: TRACK_W, height: ROW_H, right: left + TRACK_W, bottom: top + ROW_H };
      return { ...rect, toJSON: () => rect } as DOMRect;
    });
  });

  afterEach(() => {
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  const scheduler = () => document.querySelector('.msu-scheduler') as HTMLElement;
  const init = { button: 0, isPrimary: true, pointerId: 1, pointerType: 'mouse' };

  it('sets data-dragging while a drag is active and animates nothing during it', async () => {
    const { props } = setup();
    const el = shiftEl('s1');
    fireEvent.pointerDown(el, { ...init, clientX: 100, clientY: Y.ana });
    fireEvent.pointerMove(el, { ...init, clientX: 108, clientY: Y.ana });
    fireEvent.pointerMove(el, { ...init, clientX: 150, clientY: Y.ana });
    expect(scheduler()).toHaveAttribute('data-dragging');
    expect(animate).not.toHaveBeenCalled();
    fireEvent.pointerUp(el, { ...init, clientX: 150, clientY: Y.ana });
    await waitFor(() => expect(props.onMove).toHaveBeenCalledTimes(1));
    expect(scheduler()).not.toHaveAttribute('data-dragging');
  });

  it('glides a dropped shift from where it was dropped to its new slot (FLIP)', async () => {
    setup();
    gesture(shiftEl('s1'), { x: 100, y: Y.ana }, { x: 150, y: Y.ana });
    await waitFor(() => expect(animate).toHaveBeenCalledTimes(1));
    const [frames] = animate.mock.calls[0] as [Keyframe[]];
    const dx = parseFloat(/translate\((-?[\d.]+)px/.exec(String(frames[0]!.transform))![1]!);
    // The shift moved 50 px later (600 min, snapped): it starts 50 px to the left of its new slot.
    expect(dx).toBeCloseTo(-50, 0);
  });

  it('does not glide a dropped shift under reduced motion', async () => {
    stubMatchMedia(true);
    const { props } = setup();
    gesture(shiftEl('s1'), { x: 100, y: Y.ana }, { x: 150, y: Y.ana });
    await waitFor(() => expect(props.onMove).toHaveBeenCalledTimes(1));
    expect(animate).not.toHaveBeenCalled();
  });
});
