'use client';

// Report a restaurant (worker side) or a worker (restaurant side). Exactly one target per report; the reason is required.
import { useId, useState, type FormEvent } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { reportRestaurantAsWorker, reportWorkerAsRestaurant } from './actions';

const copy = esPR.ratings.report;

export type ReportFormProps =
  | { side: 'worker'; restaurantId: string }
  | { side: 'restaurant'; restaurantId: string; workerUserId: string };

export function ReportForm(props: ReportFormProps) {
  const id = useId();
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage(null);
    const result =
      props.side === 'worker'
        ? await reportRestaurantAsWorker({ restaurantId: props.restaurantId, reason })
        : await reportWorkerAsRestaurant({ restaurantId: props.restaurantId, subjectUserId: props.workerUserId, reason });
    setPending(false);
    if (result.ok) {
      setReason('');
      setMessage({ tone: 'ok', text: copy.sent });
    } else {
      setMessage({ tone: 'error', text: result.message });
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <p className="text-sm font-medium text-gray-900">{copy.open}</p>
      <label htmlFor={`report-${id}`} className="text-sm text-gray-800">
        {copy.reason}
      </label>
      <textarea
        id={`report-${id}`}
        className="rounded-md border border-gray-300 px-2 py-1 text-sm text-gray-900"
        rows={2}
        maxLength={1000}
        required
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <div>
        <button
          type="submit"
          disabled={pending || reason.trim() === ''}
          className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-900 disabled:opacity-50"
        >
          {copy.submit}
        </button>
      </div>
      {message ? (
        <p role={message.tone === 'error' ? 'alert' : 'status'} className={message.tone === 'error' ? 'text-sm text-red-700' : 'text-sm text-gray-700'}>
          {message.text}
        </p>
      ) : null}
    </form>
  );
}
