'use client';

// Pago automático (T1105): the owner picks Apagado, every worker, or the listed workers. The setting is saved through
// setAutoPayAction, which re-checks the owner role and the worker list on the server. Radios other than Apagado are
// disabled until the restaurant has a saved card, because Payments refuses them without one.
import { buttonVariants } from 'components/ui/button';
import { useState, type FormEvent } from 'react';
import type { AutoPayMode } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Avatar } from 'components/common/Avatar';
import { setAutoPayAction } from './actions';
import type { AutoPayWorkerRow } from './autoPayWorkers';

const copy = esPR.payments.autoPay;
const MODES: readonly AutoPayMode[] = ['OFF', 'ALL', 'SELECTED'];

export type AutoPayCardProps = {
  restaurantId: string;
  setting: { mode: AutoPayMode; workerUserIds: string[]; hasPaymentMethod: boolean };
  /** The SELECTED checklist: distinct workers with charges at this restaurant (capped at 200 today). */
  workers: AutoPayWorkerRow[];
};

type Status = { kind: 'saved' } | { kind: 'error'; message: string } | null;

export function AutoPayCard({ restaurantId, setting, workers }: AutoPayCardProps) {
  const [mode, setMode] = useState<AutoPayMode>(setting.mode);
  const [selected, setSelected] = useState<string[]>(() => setting.workerUserIds.filter((id) => workers.some((w) => w.userId === id)));
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  const needsCard = !setting.hasPaymentMethod;
  const selectedEmpty = mode === 'SELECTED' && selected.length === 0;
  const saveDisabled = saving || selectedEmpty || (needsCard && mode !== 'OFF');

  function toggleWorker(userId: string, checked: boolean) {
    setSelected((current) => (checked ? [...current.filter((id) => id !== userId), userId] : current.filter((id) => id !== userId)));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setStatus(null);
    const input = mode === 'SELECTED' ? { mode, workerUserIds: selected } : { mode };
    const res = await setAutoPayAction(restaurantId, input);
    setSaving(false);
    if (res.ok) {
      setStatus({ kind: 'saved' });
      return;
    }
    const messages: Record<string, string> = copy.errors;
    setStatus({ kind: 'error', message: messages[res.code] ?? copy.errors.UNAVAILABLE });
  }

  return (
    <section aria-labelledby="autopay-title" className="flex flex-col gap-3 rounded-panel border border-border bg-card p-4 shadow-soft">
      <h2 id="autopay-title" className="text-base font-semibold text-gray-900">
        {copy.title}
      </h2>
      <p className="text-sm text-gray-700">{copy.explain}</p>

      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">{copy.title}</legend>
          {MODES.map((option) => {
            const disabled = option !== 'OFF' && needsCard;
            return (
              <label key={option} className={`flex items-center gap-2 text-sm ${disabled ? 'text-gray-400' : 'text-gray-900'}`}>
                <input
                  type="radio"
                  name="autopay-mode"
                  value={option}
                  checked={mode === option}
                  disabled={disabled}
                  onChange={() => setMode(option)}
                  className="h-4 w-4"
                />
                {copy.modes[option]}
              </label>
            );
          })}
        </fieldset>

        {needsCard ? (
          <p className="text-sm text-gray-800">
            {copy.needCard}{' '}
            <a href="#method-title" className="font-medium text-gray-900 underline">
              {copy.needCardLink}
            </a>
          </p>
        ) : null}

        {mode === 'SELECTED' ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold text-foreground">{copy.workers}</legend>
            {workers.length === 0 ? <p className="text-sm text-muted-foreground">{copy.noWorkers}</p> : null}
            <ul className="grid gap-2">
              {workers.map((worker) => {
                const name = worker.name ?? copy.workerFallback;
                return (
                  <li key={worker.userId}>
                    <label className="flex items-center gap-3 rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-900">
                      <input
                        type="checkbox"
                        checked={selected.includes(worker.userId)}
                        onChange={(e) => toggleWorker(worker.userId, e.target.checked)}
                        className="h-4 w-4"
                      />
                      <Avatar src={worker.photoUrl} name={name} size={32} />
                      <span className="flex flex-col">
                        <span className="font-medium">{name}</span>
                        <span className="text-sm text-muted-foreground">{copy.shiftsWorked(worker.shifts)}</span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            {selectedEmpty ? <p className="text-sm text-muted-foreground">{copy.selectOne}</p> : null}
          </fieldset>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saveDisabled}
            className={buttonVariants()}
          >
            {saving ? copy.saving : copy.save}
          </button>
          {status?.kind === 'saved' ? (
            <p role="status" className="text-sm text-green-800">
              {copy.saved}
            </p>
          ) : null}
          {status?.kind === 'error' ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {status.message}
            </p>
          ) : null}
        </div>
      </form>
    </section>
  );
}
