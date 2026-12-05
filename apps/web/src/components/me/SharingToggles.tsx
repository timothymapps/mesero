'use client';

import { useState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { shareAvailability, unshareAvailability } from './actions';
import { meErrorMessage } from './messages';

export type SharingRestaurant = { restaurantId: string; name: string };

/** One switch per active restaurant. Only the restaurant id and name are shown; nothing about other people. */
export function SharingToggles({
  restaurants,
  sharedWith,
}: {
  restaurants: SharingRestaurant[];
  sharedWith: string[];
}) {
  const [shared, setShared] = useState<Set<string>>(() => new Set(sharedWith));
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function flip(restaurantId: string, on: boolean) {
    setShared((prev) => {
      const next = new Set(prev);
      if (on) next.add(restaurantId);
      else next.delete(restaurantId);
      return next;
    });
  }

  async function toggle(restaurantId: string) {
    const turnOn = !shared.has(restaurantId);
    setError(null);
    setPendingId(restaurantId);
    flip(restaurantId, turnOn);
    let failedCode: string | null = null;
    try {
      const result = turnOn ? await shareAvailability(restaurantId) : await unshareAvailability(restaurantId);
      if (!result.ok) failedCode = result.code;
    } catch {
      failedCode = 'generic';
    }
    if (failedCode !== null) {
      // Revert the optimistic change so the switch matches the stored state.
      flip(restaurantId, !turnOn);
      setError(meErrorMessage(failedCode));
    }
    setPendingId(null);
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold text-foreground">{esPR.me.availability.sharingTitle}</h2>
      <p className="text-sm text-muted-foreground">{esPR.me.availability.sharingBody}</p>
      {restaurants.length === 0 ? <p className="text-sm text-muted-foreground">{esPR.me.availability.sharingNone}</p> : null}
      <ul className="flex flex-col gap-2">
        {restaurants.map((r) => (
          <li key={r.restaurantId}>
            <label className="flex min-h-11 items-center gap-3 text-sm text-foreground">
              <input
                type="checkbox"
                role="switch"
                className="size-5 accent-primary"
                checked={shared.has(r.restaurantId)}
                disabled={pendingId === r.restaurantId}
                onChange={() => toggle(r.restaurantId)}
              />
              <span>
                {esPR.me.availability.shareWith} {r.name}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {error ? <p role="alert" className="text-sm font-medium text-destructive">{error}</p> : null}
    </section>
  );
}
