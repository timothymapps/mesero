'use client';

// Report a restaurant (worker side) or a worker (restaurant side). Exactly one target per report; the reason is required.
import { useId, useState, type FormEvent } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { controlClasses } from 'components/ui/input';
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
      <p className="text-sm font-semibold text-foreground">{copy.open}</p>
      <label htmlFor={`report-${id}`} className="text-sm font-semibold text-foreground">
        {copy.reason}
      </label>
      <textarea
        id={`report-${id}`}
        className={controlClasses}
        rows={2}
        maxLength={1000}
        required
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <div>
        <Button type="submit" variant="outline" disabled={pending || reason.trim() === ''}>
          {copy.submit}
        </Button>
      </div>
      {message ? (
        <p role={message.tone === 'error' ? 'alert' : 'status'} className={message.tone === 'error' ? 'text-sm font-medium text-destructive' : 'text-sm text-foreground'}>
          {message.text}
        </p>
      ) : null}
    </form>
  );
}
