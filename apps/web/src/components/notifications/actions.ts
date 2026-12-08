'use server';
// Notification settings actions (T701). The actor is always the session user, never a form field.
import { revalidatePath } from 'next/cache';
import { DeletePushSubscriptionBody, IsoDateTime, PushSubscriptionBody } from '@mesero/contracts';
import { requireUser } from 'lib/session';
import { notifications, ServiceError, workerContext } from 'server/clients';
import { parsePreferencesForm } from './preferences';
import type { NotificationsResult } from './messages';

function codeOf(e: unknown): string {
  if (e instanceof ServiceError) return e.code;
  return 'UNAVAILABLE';
}

/** Registers this browser's push subscription. The argument is the browser's PushSubscription JSON. */
export async function subscribePushAction(subscriptionJson: unknown): Promise<NotificationsResult> {
  const user = await requireUser();
  const parsed = PushSubscriptionBody.safeParse(subscriptionJson);
  if (!parsed.success) return { ok: false, code: 'VALIDATION' };
  try {
    await notifications().subscribePush(workerContext(user.id), parsed.data);
  } catch (e) {
    return { ok: false, code: codeOf(e) };
  }
  return { ok: true };
}

/** Removes this browser's push subscription (by endpoint) from the caller's account. */
export async function unsubscribePushAction(endpoint: string): Promise<NotificationsResult> {
  const user = await requireUser();
  const parsed = DeletePushSubscriptionBody.safeParse({ endpoint });
  if (!parsed.success) return { ok: false, code: 'VALIDATION' };
  try {
    await notifications().unsubscribePush(workerContext(user.id), parsed.data);
  } catch (e) {
    return { ok: false, code: codeOf(e) };
  }
  return { ok: true };
}

/** Saves the channel switches and quiet hours from PreferencesForm. */
export async function savePreferencesAction(_prev: NotificationsResult, formData: FormData): Promise<NotificationsResult> {
  const user = await requireUser();
  const parsed = parsePreferencesForm(formData);
  if (!parsed.ok) return { ok: false, code: parsed.code };
  try {
    await notifications().putMyPreferences(workerContext(user.id), parsed.body);
  } catch (e) {
    return { ok: false, code: codeOf(e) };
  }
  revalidatePath('/me/notifications');
  return { ok: true };
}

/**
 * Marks the caller's notifications read up to `upTo` (the newest entry the list showed, T1822). Called once when the
 * list opens; no revalidation, so the "Nuevo" marks stay on screen until the next visit.
 */
export async function markInboxSeenAction(upTo: string): Promise<NotificationsResult> {
  const user = await requireUser();
  const parsed = IsoDateTime.safeParse(upTo);
  if (!parsed.success) return { ok: false, code: 'VALIDATION' };
  try {
    await notifications().markInboxSeen(workerContext(user.id), parsed.data);
  } catch (e) {
    return { ok: false, code: codeOf(e) };
  }
  return { ok: true };
}
