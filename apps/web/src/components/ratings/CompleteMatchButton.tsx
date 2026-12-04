'use client';

// Restaurant marks a booked shift as worked, once it has started.
import { useState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { completeMatchAsRestaurant } from './actions';

const copy = esPR.ratings.complete;

export function CompleteMatchButton({ restaurantId, matchId }: { restaurantId: string; matchId: string }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  async function onClick() {
    setPending(true);
    setMessage(null);
    const result = await completeMatchAsRestaurant({ restaurantId, matchId });
    setPending(false);
    setMessage(result.ok ? { tone: 'ok', text: copy.done } : { tone: 'error', text: result.message });
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className="w-fit rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
      >
        {copy.button}
      </button>
      {message ? (
        <p role={message.tone === 'error' ? 'alert' : 'status'} className={message.tone === 'error' ? 'text-sm text-red-700' : 'text-sm text-gray-700'}>
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
