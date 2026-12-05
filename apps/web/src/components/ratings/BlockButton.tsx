'use client';

// "Bloquear restaurante" (the worker blocks a restaurant) or "Bloquear trabajador" (the restaurant blocks a worker).
import { useState } from 'react';
import { buttonVariants } from 'components/ui/button';
import { esPR } from '@mesero/ui/i18n';
import { blockRestaurantAsWorker, blockWorkerAsRestaurant } from './actions';

const copy = esPR.ratings.block;

export type BlockButtonProps =
  | { kind: 'restaurant'; restaurantId: string }
  | { kind: 'worker'; restaurantId: string; workerUserId: string };

export function BlockButton(props: BlockButtonProps) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  async function onClick() {
    setPending(true);
    setMessage(null);
    const result =
      props.kind === 'restaurant'
        ? await blockRestaurantAsWorker({ restaurantId: props.restaurantId })
        : await blockWorkerAsRestaurant({ restaurantId: props.restaurantId, workerUserId: props.workerUserId });
    setPending(false);
    setMessage(result.ok ? { tone: 'ok', text: copy.done } : { tone: 'error', text: result.message });
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className={buttonVariants({ variant: 'destructive', className: 'w-fit' })}
      >
        {props.kind === 'restaurant' ? copy.restaurant : copy.worker}
      </button>
      {message ? (
        <p role={message.tone === 'error' ? 'alert' : 'status'} className={message.tone === 'error' ? 'text-sm text-red-700' : 'text-sm text-gray-700'}>
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
