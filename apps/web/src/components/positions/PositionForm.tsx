'use client';

import { controlClasses } from 'components/ui/input';
import { buttonVariants } from 'components/ui/button';
import { useActionState, useEffect, useState } from 'react';
import { POSITION_LABELS, PositionCode } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { createPositionAction } from './actions';
import { positionResultMessage } from './messages';

const T = esPR.owner.positions;
const fieldClass = controlClasses;
const POSITIONS = PositionCode.options;
const DEFAULT_CODE: PositionCode = 'SERVER';

/** "Agregar puesto". The name follows the chosen code until the owner types a name of their own. */
export function PositionForm({ restaurantId }: { restaurantId: string }) {
  const [state, dispatch, pending] = useActionState(createPositionAction, null);
  const [code, setCode] = useState<PositionCode>(DEFAULT_CODE);
  const [name, setName] = useState<string>(POSITION_LABELS[DEFAULT_CODE]);
  const [nameTyped, setNameTyped] = useState(false);

  // A created position clears the form back to the defaults.
  useEffect(() => {
    if (state?.ok) {
      setCode(DEFAULT_CODE);
      setName(POSITION_LABELS[DEFAULT_CODE]);
      setNameTyped(false);
    }
  }, [state]);

  const message = positionResultMessage(state);
  const failed = state !== null && !state.ok;

  return (
    <section aria-labelledby="position-form-title" className="flex flex-col gap-3 rounded-panel border border-border bg-card p-4 shadow-soft">
      <h2 id="position-form-title" className="text-base font-semibold text-gray-900">
        {T.createTitle}
      </h2>
      <form action={dispatch} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="restaurantId" value={restaurantId} />

        <label className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
          {T.fields.code}
          <select
            name="code"
            required
            value={code}
            onChange={(event) => {
              const next = PositionCode.parse(event.target.value);
              setCode(next);
              if (!nameTyped) setName(POSITION_LABELS[next]);
            }}
            className={fieldClass}
          >
            {POSITIONS.map((option) => (
              <option key={option} value={option}>
                {POSITION_LABELS[option]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
          {T.fields.name}
          <input
            type="text"
            name="name"
            required
            maxLength={60}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setNameTyped(true);
            }}
            className={fieldClass}
          />
        </label>

        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={pending}
            className={buttonVariants()}
          >
            {pending ? T.createPending : T.create}
          </button>
        </div>
      </form>
      {message ? (
        <p role={failed ? 'alert' : 'status'} className={failed ? 'text-sm font-medium text-destructive' : 'text-sm text-green-800'}>
          {message}
        </p>
      ) : null}
    </section>
  );
}
