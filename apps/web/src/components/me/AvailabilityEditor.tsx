'use client';

import { useState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import type { AvailabilityRuleInput } from '@mesero/contracts';
import { replaceMyRules } from './actions';
import { meErrorMessage } from './messages';
import { PR_TIME_ZONE } from './time';

type WeeklyRow = { key: number; weekday: number; start: string; end: string };

const fieldClass = 'rounded-md border border-gray-300 px-2 py-1 text-sm text-gray-900';

/** "HH:MM" to minutes. An end of "00:00" means the end of the day (1440). */
function toMinute(value: string, isEnd: boolean): number {
  const [h = 0, m = 0] = value.split(':').map(Number);
  const minutes = h * 60 + m;
  return isEnd && minutes === 0 ? 1440 : minutes;
}

function rowsFromRules(rules: AvailabilityRuleInput[]): WeeklyRow[] {
  return rules.flatMap((r, i) => {
    if (r.kind !== 'WEEKLY') return [];
    return [
      {
        key: i,
        weekday: r.weekday,
        start: minuteToTime(r.startMinute),
        end: minuteToTime(r.endMinute === 1440 ? 0 : r.endMinute),
      },
    ];
  });
}

function minuteToTime(minute: number): string {
  const h = Math.floor(minute / 60) % 24;
  const m = minute % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Weekly availability editor. One-off rules are not edited here, but they are sent back unchanged,
 * because replaceMyRules replaces the whole set.
 */
export function AvailabilityEditor({ initialRules }: { initialRules: AvailabilityRuleInput[] }) {
  const [rows, setRows] = useState<WeeklyRow[]>(() => rowsFromRules(initialRules));
  const [nextKey, setNextKey] = useState(() => initialRules.length + 1);
  const [oneOff] = useState<AvailabilityRuleInput[]>(() => initialRules.filter((r) => r.kind === 'ONE_OFF'));
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function update(key: number, patch: Partial<WeeklyRow>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function remove(key: number) {
    setRows((prev) => prev.filter((r) => r.key !== key));
  }

  function add() {
    setRows((prev) => [...prev, { key: nextKey, weekday: 0, start: '09:00', end: '17:00' }]);
    setNextKey((k) => k + 1);
  }

  async function save() {
    setMessage(null);
    setError(null);
    const weekly: AvailabilityRuleInput[] = [];
    for (const r of rows) {
      const startMinute = toMinute(r.start, false);
      const endMinute = toMinute(r.end, true);
      if (startMinute >= endMinute) {
        setError(esPR.me.availability.invalidRange);
        return;
      }
      weekly.push({ kind: 'WEEKLY', weekday: r.weekday, startMinute, endMinute, timezone: PR_TIME_ZONE });
    }
    setPending(true);
    try {
      const result = await replaceMyRules([...weekly, ...oneOff]);
      if (result.ok) setMessage(esPR.me.availability.saved);
      else setError(meErrorMessage(result.code));
    } catch {
      setError(esPR.me.errors.generic);
    } finally {
      setPending(false);
    }
  }

  const dayNames = esPR.me.availability.weekdays;

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-base font-semibold text-gray-900">{esPR.me.availability.weeklyTitle}</h2>
      {rows.length === 0 ? <p className="text-sm text-gray-600">{esPR.me.availability.empty}</p> : null}
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.key} className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col text-sm text-gray-700">
              {esPR.me.availability.day}
              <select
                className={fieldClass}
                value={r.weekday}
                onChange={(e) => update(r.key, { weekday: Number(e.target.value) })}
              >
                {dayNames.map((name, i) => (
                  <option key={name} value={i}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col text-sm text-gray-700">
              {esPR.me.availability.start}
              <input
                type="time"
                className={fieldClass}
                value={r.start}
                onChange={(e) => update(r.key, { start: e.target.value })}
              />
            </label>
            <label className="flex flex-col text-sm text-gray-700">
              {esPR.me.availability.end}
              <input
                type="time"
                className={fieldClass}
                value={r.end}
                onChange={(e) => update(r.key, { end: e.target.value })}
              />
            </label>
            <button
              type="button"
              className="rounded-md border border-gray-300 px-3 py-1 text-sm text-gray-900 hover:bg-gray-50"
              onClick={() => remove(r.key)}
            >
              {esPR.me.availability.remove}
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-900 hover:bg-gray-50"
          onClick={add}
        >
          {esPR.me.availability.addRule}
        </button>
        <button
          type="button"
          className="rounded-md bg-gray-900 px-3 py-1.5 text-sm text-white disabled:opacity-60"
          disabled={pending}
          onClick={save}
        >
          {pending ? esPR.me.availability.saving : esPR.me.availability.save}
        </button>
      </div>
      {oneOff.length > 0 ? <p className="text-sm text-gray-600">{esPR.me.availability.oneOffKept}</p> : null}
      {message ? <p role="status" className="text-sm text-green-700">{message}</p> : null}
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
    </section>
  );
}
