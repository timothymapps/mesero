'use client';

import { useState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { revokeInvite } from '../../actions/restaurants';

type RevokeInviteButtonProps = { restaurantId: string; inviteId: string };

export function RevokeInviteButton({ restaurantId, inviteId }: RevokeInviteButtonProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onClick() {
    setPending(true);
    setError(null);
    try {
      const result = await revokeInvite(restaurantId, inviteId);
      if (!result.ok) setError(result.error);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className="rounded-md border border-red-300 px-3 py-1 text-sm text-red-700 disabled:opacity-60"
      >
        {pending ? esPR.owner.invites.revoking : esPR.owner.invites.revoke}
      </button>
      {error ? (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
