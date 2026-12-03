'use client';

import { useState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { revealPhoneAction } from '../../actions/contact';

type RevealPhoneButtonProps = { restaurantId: string; workerUserId: string };

type RevealState =
  | { kind: 'idle' }
  | { kind: 'pending' }
  | { kind: 'shown'; phoneE164: string }
  | { kind: 'unavailable' };

/**
 * Owner-only (the parent renders this only when the server confirmed the viewer is the active owner).
 * The number lives in component state only: it is never rendered on the server or passed as a prop.
 */
export function RevealPhoneButton({ restaurantId, workerUserId }: RevealPhoneButtonProps) {
  const [state, setState] = useState<RevealState>({ kind: 'idle' });

  async function onClick() {
    setState({ kind: 'pending' });
    try {
      const result = await revealPhoneAction({ restaurantId, workerUserId });
      setState(result.ok ? { kind: 'shown', phoneE164: result.phoneE164 } : { kind: 'unavailable' });
    } catch {
      setState({ kind: 'unavailable' });
    }
  }

  if (state.kind === 'shown') {
    return (
      <a href={`tel:${state.phoneE164}`} className="text-sm text-gray-900 underline">
        {state.phoneE164}
      </a>
    );
  }
  if (state.kind === 'unavailable') {
    return <span className="text-sm text-gray-500">{esPR.team.actions.phoneUnavailable}</span>;
  }
  const pending = state.kind === 'pending';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      className="rounded-md border border-gray-300 px-3 py-1 text-sm text-gray-900 hover:bg-gray-50 disabled:opacity-60"
    >
      {pending ? esPR.team.actions.revealing : esPR.team.actions.reveal}
    </button>
  );
}
