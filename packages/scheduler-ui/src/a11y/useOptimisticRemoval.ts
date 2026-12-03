// Optimistic removal for Delete (T524). Same contract as useOptimisticShifts: the shift is hidden at once; a resolved
// promise keeps it hidden until the host's shifts array changes (props stay the source of truth); a rejected one
// restores it and re-throws the error to the caller.
import { useCallback, useMemo, useState } from 'react';
import type { SchedulerShift } from '../types';

export function useOptimisticRemoval(shifts: readonly SchedulerShift[]) {
  // id -> settled. A settled entry is dropped when the host hands us a new shifts array.
  const [removed, setRemoved] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [seen, setSeen] = useState(shifts);
  if (seen !== shifts) {
    setSeen(shifts);
    setRemoved((prev) => {
      const kept = [...prev].filter(([, settled]) => !settled);
      return kept.length === prev.size ? prev : new Map(kept);
    });
  }

  const remove = useCallback((id: string, action: () => Promise<void>): Promise<void> => {
    setRemoved((prev) => new Map(prev).set(id, false));
    let outcome: Promise<void>;
    try {
      outcome = action();
    } catch (error) {
      outcome = Promise.reject(error);
    }
    return outcome.then(
      () => setRemoved((prev) => (prev.has(id) ? new Map(prev).set(id, true) : prev)),
      (error: unknown) => {
        setRemoved((prev) => {
          const next = new Map(prev);
          next.delete(id);
          return next;
        });
        throw error;
      },
    );
  }, []);

  const hidden = useMemo(() => new Set(removed.keys()), [removed]);
  return { hidden, remove };
}
