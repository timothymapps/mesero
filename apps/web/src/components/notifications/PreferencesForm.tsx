'use client';

import { useActionState } from 'react';
import type { NotificationPreferencesDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { controlClasses } from 'components/ui/input';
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
        <legend className="mb-2 text-base font-semibold text-foreground">{copy.heading}</legend>
        <label className="flex min-h-11 items-center gap-3 text-sm text-foreground">
          <input type="checkbox" role="switch" name="PUSH" defaultChecked={initial.channels.PUSH} className="size-5 accent-primary" />
          {copy.push}
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm text-foreground">
          <input type="checkbox" role="switch" name="SMS" defaultChecked={initial.channels.SMS} className="size-5 accent-primary" />
          {copy.sms}
        </label>
        {initial.smsOptedOut ? <p className="text-sm font-medium text-foreground">{copy.smsOptedOut}</p> : null}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-base font-semibold text-foreground">{copy.quietHours}</legend>
        <p className="text-sm text-muted-foreground">{copy.quietHelp}</p>
        <div className="flex flex-wrap gap-4">
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
            {copy.quietFrom}
            <input type="time" name="quietFrom" defaultValue={minutesToTime(initial.quietHours?.startMinute)} className={`${controlClasses} sm:w-44`} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
            {copy.quietTo}
            <input type="time" name="quietTo" defaultValue={minutesToTime(initial.quietHours?.endMinute)} className={`${controlClasses} sm:w-44`} />
          </label>
        </div>
      </fieldset>

      <div className="flex flex-col gap-2">
        <Button type="submit" disabled={pending} className="self-start">
          {pending ? copy.saving : copy.save}
        </Button>
        {message ? (
          <p role={state && !state.ok ? 'alert' : 'status'} className={state && !state.ok ? 'text-sm font-medium text-destructive' : 'text-sm text-foreground'}>
            {message}
          </p>
        ) : null}
      </div>
    </form>
  );
}
