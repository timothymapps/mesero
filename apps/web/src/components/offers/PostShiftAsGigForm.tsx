'use client';

// "Publicar como gig" confirmation (T1505): the open schedule shift's position and time are fixed (they come from the
// shift); the owner confirms or changes the prefilled rate, may override the tip policy and add a note.
import Link from 'next/link';
import { startTransition, useActionState, type FormEvent } from 'react';
import { TipPolicy } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { controlClasses } from 'components/ui/input';
import { postShiftAsGigAction, type ShiftGigResult } from './shift-gig-actions';
import { isPaymentHold, postingErrorMessage } from './messages';

const T = esPR.gigFromShift;
const F = esPR.offers.owner.fields;
const labelClass = 'flex flex-col gap-1.5 text-sm font-semibold text-foreground';

export interface PostShiftAsGigFormProps {
  restaurantId: string;
  shiftId: string;
  positionLabel: string;
  windowLabel: string;
  /** Prefilled rate as dollars ("15.00"), or '' when there is nothing to suggest. */
  defaultRate: string;
  /** The rate hint under the field. */
  rateHint: string;
}

/** Copy for a failed post: the shift-specific codes first, then the posting form's. */
export function shiftGigErrorMessage(code: string): string {
  if (code === 'CONFLICT') return T.errors.CONFLICT;
  if (code === 'NOT_FOUND') return T.errors.NOT_FOUND;
  if (code === 'UNPROCESSABLE') return T.errors.UNPROCESSABLE;
  return postingErrorMessage(code);
}

export function PostShiftAsGigForm({ restaurantId, shiftId, positionLabel, windowLabel, defaultRate, rateHint }: PostShiftAsGigFormProps) {
  const [state, dispatch, pending] = useActionState<ShiftGigResult, FormData>(postShiftAsGigAction, null);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => dispatch(formData));
  }

  const done = state?.ok === true;
  const paymentHold = state !== null && !state.ok && isPaymentHold({ ok: false, scope: 'posting', code: state.code });

  return (
    <section aria-labelledby="shift-gig-title" className="flex flex-col gap-3 rounded-panel border border-divider bg-surface p-4 shadow-soft">
      <h2 id="shift-gig-title" className="text-base font-semibold text-foreground">
        {T.title}
      </h2>
      <p className="text-sm text-muted-foreground">{T.intro}</p>
      <dl className="grid gap-1 text-sm sm:grid-cols-[8rem_1fr]">
        <dt className="font-semibold text-foreground">{T.positionLabel}</dt>
        <dd>{positionLabel}</dd>
        <dt className="font-semibold text-foreground">{T.shiftLabel}</dt>
        <dd>{windowLabel}</dd>
      </dl>
      {done ? (
        <p role="status" className="text-sm text-foreground">
          {T.posted}{' '}
          <Link href={`/fill-gaps/${restaurantId}?posting=${state.postingId}`} className="font-medium underline underline-offset-2">
            {T.rankLink}
          </Link>
        </p>
      ) : (
        <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="restaurantId" value={restaurantId} />
          <input type="hidden" name="shiftId" value={shiftId} />
          <label className={labelClass}>
            {T.rateLabel}
            <input
              type="text"
              inputMode="decimal"
              name="rate"
              required
              defaultValue={defaultRate}
              placeholder="15.00"
              aria-describedby="shift-gig-rate-hint"
              className={controlClasses}
            />
            <span id="shift-gig-rate-hint" className="text-xs font-normal text-muted-foreground">
              {rateHint}
            </span>
          </label>
          <label className={labelClass}>
            {F.tipPolicy}
            <select name="tipPolicy" className={controlClasses} defaultValue="">
              <option value="">{F.tipDefault}</option>
              {TipPolicy.options.map((policy) => (
                <option key={policy} value={policy}>
                  {esPR.gigs.tipPolicy[policy]}
                </option>
              ))}
            </select>
          </label>
          <label className={`${labelClass} sm:col-span-2`}>
            {F.note}
            <input type="text" name="note" maxLength={500} className={controlClasses} />
          </label>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? T.pending : T.submit}
            </Button>
          </div>
        </form>
      )}
      {state !== null && !state.ok ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {shiftGigErrorMessage(state.code)}
          {paymentHold ? (
            <>
              {' '}
              <Link href={`/payments/${restaurantId}`} className="underline underline-offset-2">
                {esPR.offers.errors.posting.paymentsLink}
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}
