'use client';

// Confirms the worked hours of one shift (P2). Prefilled with the proposed hours. Changed hours need a reason:
// checked here as a hint, and again on the server, where the proposed hours are read from Payments.
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { controlClasses } from 'components/ui/input';
import { cn } from 'lib/utils';
import { formatDay, formatMoney, formatTime } from 'components/gigs/format';
import { confirmHoursAction } from './actions';
import { formatMinutes, payForMinutes, splitMinutes } from './format';

const T = esPR.payments.confirm;
const fieldClass = controlClasses;

export type ConfirmHoursFormProps = {
  restaurantId: string;
  matchId: string;
  shiftEndAt: string;
  hourlyRateCents: number;
  proposedMinutes: number;
  autoConfirmAt: string | null;
  /** False when the restaurant has no saved card: the charge will retry once one is added. */
  hasCard?: boolean;
};

/** Parses the hour and minute fields. Null when either is not a whole number in range. */
function readMinutes(hours: string, minutes: string): number | null {
  if (!/^\d{1,2}$/.test(hours.trim()) || !/^\d{1,2}$/.test(minutes.trim())) return null;
  const h = Number(hours);
  const m = Number(minutes);
  if (h > 24 || m > 59 || h * 60 + m > 1440) return null;
  return h * 60 + m;
}

export function ConfirmHoursForm({ restaurantId, matchId, shiftEndAt, hourlyRateCents, proposedMinutes, autoConfirmAt, hasCard = true }: ConfirmHoursFormProps) {
  const router = useRouter();
  const initial = splitMinutes(proposedMinutes);
  const [hours, setHours] = useState(String(initial.hours));
  const [minutes, setMinutes] = useState(String(initial.minutes).padStart(2, '0'));
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const total = readMinutes(hours, minutes);
  const changed = total !== null && total !== proposedMinutes;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    if (total === null) {
      setError(T.errors.VALIDATION);
      return;
    }
    if (changed && reason.trim() === '') {
      setError(T.reasonRequired);
      return;
    }
    const formData = new FormData();
    formData.set('hours', hours.trim());
    formData.set('minutes', minutes.trim());
    formData.set('reason', reason);
    setPending(true);
    const res = await confirmHoursAction(restaurantId, matchId, formData);
    setPending(false);
    if (!res.ok) {
      setError(T.errors[res.code as keyof typeof T.errors] ?? T.errors.UNAVAILABLE);
      return;
    }
    setError(null);
    setSaved(true);
    router.refresh();
  }

  const payPreview = total === null ? '—' : formatMoney(payForMinutes(hourlyRateCents, total));

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3 rounded-panel border border-divider bg-surface p-4 shadow-soft">
      <p className="text-sm font-semibold text-foreground">{`${T.shift}: ${formatDay(shiftEndAt)}`}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-foreground sm:max-w-md">
        <dt className="text-muted-foreground">{T.rate}</dt>
        <dd>{`${formatMoney(hourlyRateCents)} ${esPR.common.perHour}`}</dd>
        <dt className="text-muted-foreground">{T.proposed}</dt>
        <dd>{formatMinutes(proposedMinutes)}</dd>
      </dl>

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
          {T.hours}
          <input
            name="hours"
            type="number"
            inputMode="numeric"
            min={0}
            max={24}
            step={1}
            value={hours}
            onChange={(e) => setHours(e.target.value)}
            className={cn(fieldClass, 'w-24')}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
          {T.minutes}
          <input
            name="minutes"
            type="number"
            inputMode="numeric"
            min={0}
            max={59}
            step={1}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            className={cn(fieldClass, 'w-24')}
          />
        </label>
        <p className="text-sm text-foreground">
          {T.pay}: <span className="font-medium">{payPreview}</span>
        </p>
      </div>

      {changed ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`reason-${matchId}`} className="text-sm font-semibold text-foreground">
            {T.reason}
          </label>
          <textarea
            id={`reason-${matchId}`}
            name="reason"
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-describedby={`reason-hint-${matchId}`}
            className={fieldClass}
          />
          <p id={`reason-hint-${matchId}`} className="text-sm text-muted-foreground">
            {T.reasonHint}
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? T.submitting : T.submit}
        </Button>
        {autoConfirmAt ? (
          <p className="text-sm text-muted-foreground">{T.autoConfirm.replace('{when}', `${formatDay(autoConfirmAt)}, ${formatTime(autoConfirmAt)}`)}</p>
        ) : null}
        {!hasCard ? (
          <p className="text-sm text-foreground">
            {T.noCard}{' '}
            <a href="#payment-method" className="font-medium underline">
              {T.noCardLink}
            </a>
          </p>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      {saved && !error ? (
        <p role="status" className="text-sm text-foreground">
          {T.confirmed}
        </p>
      ) : null}
    </form>
  );
}
