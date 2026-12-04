'use client';

// Confirms the worked hours of one shift (P2). Prefilled with the proposed hours. Changed hours need a reason:
// checked here as a hint, and again on the server, where the proposed hours are read from Payments.
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { esPR } from '@mesero/ui/i18n';
import { formatDay, formatMoney, formatTime } from 'components/gigs/format';
import { confirmHoursAction } from './actions';
import { formatMinutes, payForMinutes, splitMinutes } from './format';

const T = esPR.payments.confirm;
const fieldClass = 'rounded-md border border-gray-300 px-2 py-1 text-sm text-gray-900';

export type ConfirmHoursFormProps = {
  restaurantId: string;
  matchId: string;
  shiftEndAt: string;
  hourlyRateCents: number;
  proposedMinutes: number;
  autoConfirmAt: string | null;
};

/** Parses the hour and minute fields. Null when either is not a whole number in range. */
function readMinutes(hours: string, minutes: string): number | null {
  if (!/^\d{1,2}$/.test(hours.trim()) || !/^\d{1,2}$/.test(minutes.trim())) return null;
  const h = Number(hours);
  const m = Number(minutes);
  if (h > 24 || m > 59 || h * 60 + m > 1440) return null;
  return h * 60 + m;
}

export function ConfirmHoursForm({ restaurantId, matchId, shiftEndAt, hourlyRateCents, proposedMinutes, autoConfirmAt }: ConfirmHoursFormProps) {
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
    <form onSubmit={onSubmit} className="flex flex-col gap-3 rounded-lg border border-gray-200 bg-white p-4">
      <p className="text-sm font-semibold text-gray-900">{`${T.shift}: ${formatDay(shiftEndAt)}`}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-gray-800 sm:max-w-md">
        <dt className="text-gray-600">{T.rate}</dt>
        <dd>{`${formatMoney(hourlyRateCents)} ${esPR.common.perHour}`}</dd>
        <dt className="text-gray-600">{T.proposed}</dt>
        <dd>{formatMinutes(proposedMinutes)}</dd>
      </dl>

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm text-gray-700">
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
            className={`${fieldClass} w-20`}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm text-gray-700">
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
            className={`${fieldClass} w-20`}
          />
        </label>
        <p className="text-sm text-gray-800">
          {T.pay}: <span className="font-medium">{payPreview}</span>
        </p>
      </div>

      {changed ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`reason-${matchId}`} className="text-sm text-gray-700">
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
          <p id={`reason-hint-${matchId}`} className="text-xs text-gray-600">
            {T.reasonHint}
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60"
        >
          {pending ? T.submitting : T.submit}
        </button>
        {autoConfirmAt ? (
          <p className="text-xs text-gray-600">{T.autoConfirm.replace('{when}', `${formatDay(autoConfirmAt)}, ${formatTime(autoConfirmAt)}`)}</p>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {saved && !error ? (
        <p role="status" className="text-sm text-gray-800">
          {T.confirmed}
        </p>
      ) : null}
    </form>
  );
}
