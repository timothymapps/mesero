'use client';

// Forms for time off and swaps (T1505). Each posts to a Server Action that re-checks the membership; the result line is
// a status (success) or an alert (failure), never service text.
import { createContext, startTransition, useActionState, useCallback, useContext, useId, useState, type FormEvent, type ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { controlClasses } from 'components/ui/input';
import {
  cancelSwapAction,
  cancelTimeOffAction,
  decideSwapAction,
  decideTimeOffAction,
  requestSwapAction,
  requestTimeOffAction,
  type RequestResult,
} from './actions';
import { requestResultMessage } from './messages';

const S = esPR.requests.staff;
const labelClass = 'flex flex-col gap-1.5 text-sm font-semibold text-foreground';

type Action = (prev: RequestResult, formData: FormData) => Promise<RequestResult>;

function useRequestAction(action: Action) {
  const [state, dispatch, pending] = useActionState<RequestResult, FormData>(action, null);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => dispatch(formData));
  };
  return { state, pending, onSubmit };
}

function ResultLine({ state }: { state: RequestResult }) {
  const message = requestResultMessage(state);
  if (!message) return null;
  const failed = state !== null && !state.ok;
  return (
    <p role={failed ? 'alert' : 'status'} className={failed ? 'text-sm font-medium text-destructive' : 'text-sm text-foreground'}>
      {message}
    </p>
  );
}

/** "Pedir días libres": first and last day (Puerto Rico), optional reason seen only by the requester and managers. */
export function TimeOffForm({ restaurantId, minDate }: { restaurantId: string; minDate: string }) {
  const { state, pending, onSubmit } = useRequestAction(requestTimeOffAction);
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="restaurantId" value={restaurantId} />
        <label className={labelClass}>
          {S.from}
          <input type="date" name="from" required min={minDate} className={controlClasses} />
        </label>
        <label className={labelClass}>
          {S.to}
          <input type="date" name="to" required min={minDate} className={controlClasses} />
        </label>
        <label className={`${labelClass} sm:col-span-2`}>
          {S.reason}
          <input type="text" name="reason" maxLength={500} aria-describedby={`${id}-reason`} className={controlClasses} />
          <span id={`${id}-reason`} className="text-xs font-normal text-muted-foreground">
            {S.reasonHelp}
          </span>
        </label>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? S.pending : S.submit}
          </Button>
        </div>
      </form>
      <ResultLine state={state} />
    </div>
  );
}

export interface SwapOption {
  id: string;
  label: string;
}

/** "Pasar un turno a un compañero": one of the caller's upcoming shifts and an active colleague. */
export function SwapForm({ restaurantId, shifts, colleagues }: { restaurantId: string; shifts: readonly SwapOption[]; colleagues: readonly SwapOption[] }) {
  const { state, pending, onSubmit } = useRequestAction(requestSwapAction);
  if (shifts.length === 0) return <p className="text-sm text-muted-foreground">{S.noShiftsToSwap}</p>;
  if (colleagues.length === 0) return <p className="text-sm text-muted-foreground">{S.noColleagues}</p>;
  return (
    <div className="flex flex-col gap-2">
      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="restaurantId" value={restaurantId} />
        <label className={labelClass}>
          {S.swapShift}
          <select name="shiftId" required className={controlClasses}>
            {shifts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          {S.swapTo}
          <select name="toStaffId" required className={controlClasses}>
            {colleagues.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? S.pending : S.swapSubmit}
          </Button>
        </div>
      </form>
      <ResultLine state={state} />
    </div>
  );
}

const ACTIONS = {
  cancelTimeOff: cancelTimeOffAction,
  cancelSwap: cancelSwapAction,
  decideTimeOff: decideTimeOffAction,
  decideSwap: decideSwapAction,
} as const;

const DecisionContext = createContext<((message: string) => void) | null>(null);

/**
 * The owner's list of pending requests (T1818). A decided row leaves the list when the page refreshes, which would take
 * its message with it, so the result of Aprobar / Rechazar is shown here, in a status line that stays on the page.
 */
export function DecisionNotice({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('');
  return (
    <DecisionContext.Provider value={setMessage}>
      <p role="status" className="text-sm text-foreground">
        {message}
      </p>
      {children}
    </DecisionContext.Provider>
  );
}

/** One small form per button: Retirar (requester) or Aprobar / Rechazar (owner, manager). */
export function RequestButton({
  kind,
  restaurantId,
  id,
  decision,
  label,
  accessibleLabel,
  variant = 'outline',
}: {
  kind: keyof typeof ACTIONS;
  restaurantId: string;
  id: string;
  decision?: 'APPROVED' | 'DENIED';
  label: string;
  /** Names the button for screen readers when the visible label alone is ambiguous in a list. */
  accessibleLabel?: string;
  variant?: 'outline' | 'default' | 'destructive';
}) {
  const report = useContext(DecisionContext);
  // Inside a DecisionNotice the success line goes there (the row is about to leave), so the row only shows failures.
  const run = useCallback(
    async (prev: RequestResult, formData: FormData): Promise<RequestResult> => {
      const result = await ACTIONS[kind](prev, formData);
      if (report && result !== null && result.ok) report(requestResultMessage(result) ?? '');
      return result;
    },
    [kind, report],
  );
  const { state, pending, onSubmit } = useRequestAction(run);
  return (
    <form onSubmit={onSubmit} className="inline-flex flex-col gap-1">
      <input type="hidden" name="restaurantId" value={restaurantId} />
      <input type="hidden" name="id" value={id} />
      {decision ? <input type="hidden" name="decision" value={decision} /> : null}
      <Button type="submit" size="sm" variant={variant} disabled={pending || state?.ok === true} aria-label={accessibleLabel}>
        {pending ? esPR.requests.owner.pending : label}
      </Button>
      {report && state?.ok ? null : <ResultLine state={state} />}
    </form>
  );
}
