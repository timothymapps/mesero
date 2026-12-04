'use client';

import { useActionState } from 'react';
import type { NotificationPreferencesDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { savePreferencesAction } from './actions';
import { preferencesErrorMessage, type NotificationsResult } from './messages';
import { minutesToTime } from './time';

/** Channel switches and quiet hours. EMAIL is not shown; its value is kept as returned. */
export function PreferencesForm({ initial }: { initial: NotificationPreferencesDto }) {
  const copy = esPR.notifications.preferences;
  const [state, dispatch, pending] = useActionState<NotificationsResult, FormData>(savePreferencesAction, null);
  const message = state === null ? null : state.ok ? copy.saved : preferencesErrorMessage(state.code);

  return (
    <form action={dispatch} className="flex flex-col gap-6">
      <input type="hidden" name="EMAIL" value={String(initial.channels.EMAIL)} />

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-base font-semibold text-gray-900">{copy.heading}</legend>
        <label className="flex items-center gap-3 text-sm text-gray-800">
          <input type="checkbox" role="switch" name="PUSH" defaultChecked={initial.channels.PUSH} className="h-4 w-4" />
          {copy.push}
        </label>
        <label className="flex items-center gap-3 text-sm text-gray-800">
          <input type="checkbox" role="switch" name="SMS" defaultChecked={initial.channels.SMS} className="h-4 w-4" />
          {copy.sms}
        </label>
        {initial.smsOptedOut ? <p className="text-sm text-amber-800">{copy.smsOptedOut}</p> : null}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-base font-semibold text-gray-900">{copy.quietHours}</legend>
        <p className="text-sm text-gray-600">{copy.quietHelp}</p>
        <div className="flex flex-wrap gap-4">
          <label className="flex flex-col gap-1 text-sm text-gray-800">
            {copy.quietFrom}
            <input type="time" name="quietFrom" defaultValue={minutesToTime(initial.quietHours?.startMinute)} className="rounded-md border border-gray-300 px-2 py-1" />
          </label>
          <label className="flex flex-col gap-1 text-sm text-gray-800">
            {copy.quietTo}
            <input type="time" name="quietTo" defaultValue={minutesToTime(initial.quietHours?.endMinute)} className="rounded-md border border-gray-300 px-2 py-1" />
          </label>
        </div>
      </fieldset>

      <div className="flex flex-col gap-2">
        <button type="submit" disabled={pending} className="inline-flex self-start rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60">
          {pending ? copy.saving : copy.save}
        </button>
        {message ? (
          <p role={state && !state.ok ? 'alert' : 'status'} className="text-sm text-gray-800">
            {message}
          </p>
        ) : null}
      </div>
    </form>
  );
}
