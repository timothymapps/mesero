// Optimistic overlay for host-owned shifts (T523). A change is shown at once; the host promise decides the outcome:
// - resolve: the override is kept until the host's props change (props stay the source of truth), then pruned;
// - reject: the override is removed (rollback) and the error is re-thrown to the caller, not swallowed.
// While a promise is outstanding the shift id is "pending". A create shows a draft ghost until it settles.
import { useCallback, useMemo, useState } from 'react';
import type { SchedulerShift } from '../types';

export interface Placement {
  resourceId: string | null;
  start: string;
  end: string;
}

interface Override {
  placement: Placement;
  settled: boolean;
}

function withoutKey<T>(map: ReadonlyMap<string, T>, key: string): ReadonlyMap<string, T> {
  const next = new Map(map);
  next.delete(key);
  return next;
}

export function useOptimisticShifts(shifts: readonly SchedulerShift[]) {
  const [overrides, setOverrides] = useState<ReadonlyMap<string, Override>>(() => new Map());
  const [inFlight, setInFlight] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [draft, setDraft] = useState<Placement | null>(null);

  // Settled overrides are dropped as soon as the host hands us a new shifts array (adjusting state during render,
  // the React-recommended pattern for "reset when a prop changes").
  const [seen, setSeen] = useState(shifts);
  if (seen !== shifts) {
    setSeen(shifts);
    setOverrides((prev) => {
      const kept = [...prev].filter(([, o]) => !o.settled);
      return kept.length === prev.size ? prev : new Map(kept);
    });
  }

  const change = useCallback((id: string, placement: Placement, action: () => Promise<void>): Promise<void> => {
    const entry: Override = { placement, settled: false };
    setOverrides((prev) => new Map(prev).set(id, entry));
    setInFlight((prev) => new Map(prev).set(id, (prev.get(id) ?? 0) + 1));
    const finish = () =>
      setInFlight((prev) => {
        const left = (prev.get(id) ?? 1) - 1;
        return left > 0 ? new Map(prev).set(id, left) : withoutKey(prev, id);
      });

    let outcome: Promise<void>;
    try {
      outcome = action();
    } catch (error) {
      outcome = Promise.reject(error);
    }
    return outcome.then(
      () => {
        // Only the override this call created is touched; a newer change on the same id keeps its own entry.
        setOverrides((prev) => (prev.get(id) === entry ? new Map(prev).set(id, { ...entry, settled: true }) : prev));
        finish();
      },
      (error: unknown) => {
        setOverrides((prev) => (prev.get(id) === entry ? withoutKey(prev, id) : prev));
        finish();
        throw error;
      },
    );
  }, []);

  const create = useCallback((placement: Placement, action: () => Promise<void>): Promise<void> => {
    setDraft(placement);
    let outcome: Promise<void>;
    try {
      outcome = action();
    } catch (error) {
      outcome = Promise.reject(error);
    }
    return outcome.then(
      () => setDraft(null),
      (error: unknown) => {
        setDraft(null);
        throw error;
      },
    );
  }, []);

  const view = useMemo(
    () =>
      shifts.map((s) => {
        const o = overrides.get(s.id);
        return o ? { ...s, resourceId: o.placement.resourceId, start: o.placement.start, end: o.placement.end } : s;
      }),
    [shifts, overrides],
  );

  const pending = useMemo(() => new Set(inFlight.keys()), [inFlight]);

  return { shifts: view, pending, draft, change, create };
}
