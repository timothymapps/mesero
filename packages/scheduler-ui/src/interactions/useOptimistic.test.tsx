// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { SchedulerShift } from '../types';
import { useOptimisticShifts, type Placement } from './useOptimistic';

afterEach(cleanup);

const base: SchedulerShift = {
  id: 's1',
  resourceId: 'p0',
  start: '2027-03-01T14:00:00.000Z',
  end: '2027-03-01T18:00:00.000Z',
  label: 'Mesero',
  tone: 'default',
  version: 1,
};
const moved: Placement = { resourceId: 'p1', start: '2027-03-01T18:00:00.000Z', end: '2027-03-01T22:00:00.000Z' };

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useOptimisticShifts', () => {
  it('applies a change immediately and marks the shift pending while the promise is outstanding', async () => {
    const d = deferred();
    const { result } = renderHook(({ shifts }) => useOptimisticShifts(shifts), { initialProps: { shifts: [base] } });
    let done!: Promise<void>;
    act(() => {
      done = result.current.change('s1', moved, () => d.promise);
    });
    expect(result.current.shifts[0]).toMatchObject({ id: 's1', resourceId: 'p1', start: moved.start, end: moved.end });
    expect(result.current.pending.has('s1')).toBe(true);
    await act(async () => {
      d.resolve();
      await done;
    });
    expect(result.current.pending.has('s1')).toBe(false);
    // Props are the source of truth: the override still shows the change until the host sends new shifts.
    expect(result.current.shifts[0]).toMatchObject({ resourceId: 'p1' });
  });

  it('drops a settled override once the host sends a new shifts array', async () => {
    const d = deferred();
    const { result, rerender } = renderHook(({ shifts }) => useOptimisticShifts(shifts), { initialProps: { shifts: [base] } });
    let done!: Promise<void>;
    act(() => {
      done = result.current.change('s1', moved, () => d.promise);
    });
    await act(async () => {
      d.resolve();
      await done;
    });
    rerender({ shifts: [{ ...base, resourceId: 'p1', start: moved.start, end: moved.end, version: 2 }] });
    expect(result.current.shifts[0]).toMatchObject({ resourceId: 'p1', version: 2 });
    rerender({ shifts: [{ ...base, version: 3 }] });
    // No override left: the host's latest data wins again.
    expect(result.current.shifts[0]).toMatchObject({ resourceId: 'p0', version: 3 });
  });

  it('rolls back on reject, clears pending, and re-throws the error to the caller', async () => {
    const d = deferred();
    const reason = new Error('occupied');
    const { result } = renderHook(({ shifts }) => useOptimisticShifts(shifts), { initialProps: { shifts: [base] } });
    let done!: Promise<void>;
    act(() => {
      done = result.current.change('s1', moved, () => d.promise);
    });
    expect(result.current.shifts[0]).toMatchObject({ resourceId: 'p1' });
    const caught = done.catch((error: unknown) => error);
    await act(async () => {
      d.reject(reason);
      await caught;
    });
    expect(await caught).toBe(reason);
    expect(result.current.shifts[0]).toBe(base);
    expect(result.current.pending.size).toBe(0);
  });

  it('rolls back when the action throws synchronously', async () => {
    const { result } = renderHook(({ shifts }) => useOptimisticShifts(shifts), { initialProps: { shifts: [base] } });
    let done!: Promise<void>;
    act(() => {
      done = result.current.change('s1', moved, () => {
        throw new Error('boom');
      });
    });
    await act(async () => {
      await done.catch(() => undefined);
    });
    expect(result.current.shifts[0]).toBe(base);
  });

  it('keeps a newer change on the same shift when an older one rolls back', async () => {
    const first = deferred();
    const second = deferred();
    const newer: Placement = { resourceId: 'p2', start: base.start, end: base.end };
    const { result } = renderHook(({ shifts }) => useOptimisticShifts(shifts), { initialProps: { shifts: [base] } });
    let a!: Promise<void>;
    let b!: Promise<void>;
    act(() => {
      a = result.current.change('s1', moved, () => first.promise);
      b = result.current.change('s1', newer, () => second.promise);
    });
    const aCaught = a.catch(() => undefined);
    const bCaught = b.catch(() => undefined);
    await act(async () => {
      first.reject(new Error('stale'));
      await aCaught;
    });
    expect(result.current.shifts[0]).toMatchObject({ resourceId: 'p2' });
    expect(result.current.pending.has('s1')).toBe(true);
    await act(async () => {
      second.resolve();
      await bCaught;
    });
    expect(result.current.pending.size).toBe(0);
  });

  it('shows a draft while a create is pending and clears it when the promise settles', async () => {
    const ok = deferred();
    const draft: Placement = { resourceId: null, start: base.start, end: base.end };
    const { result } = renderHook(({ shifts }) => useOptimisticShifts(shifts), { initialProps: { shifts: [base] } });
    let done!: Promise<void>;
    act(() => {
      done = result.current.create(draft, () => ok.promise);
    });
    expect(result.current.draft).toEqual(draft);
    await act(async () => {
      ok.resolve();
      await done;
    });
    expect(result.current.draft).toBeNull();
  });

  it('clears the draft and re-throws when a create is rejected', async () => {
    const bad = deferred();
    const draft: Placement = { resourceId: 'p0', start: base.start, end: base.end };
    const { result } = renderHook(({ shifts }) => useOptimisticShifts(shifts), { initialProps: { shifts: [base] } });
    let done!: Promise<void>;
    act(() => {
      done = result.current.create(draft, () => bad.promise);
    });
    const caught = done.catch((error: unknown) => error);
    await act(async () => {
      bad.reject(new Error('overlap'));
      await caught;
    });
    expect(await caught).toEqual(new Error('overlap'));
    expect(result.current.draft).toBeNull();
  });
});
