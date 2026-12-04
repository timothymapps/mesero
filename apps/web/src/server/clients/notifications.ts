// Typed Notifications client (M7). docs/plan/api.md "Notifications". User-level: use workerContext(userId);
// the token subject is the only user a call can read or change.
import { NotificationPreferencesDto, type DeletePushSubscriptionBody, type PushSubscriptionBody, type PutPreferencesBody } from '@mesero/contracts';
import { callService, type CallContext, type ServiceConfig } from './http';

type In<T> = T extends { _input: infer I } ? I : never;

export function notificationsClient(cfg: Omit<ServiceConfig, 'service'>) {
  const c: ServiceConfig = { ...cfg, service: 'notifications' };
  return {
    /** The caller's channel switches, quiet hours and SMS opt-out flag. Never the phone number. */
    myPreferences: (ctx: CallContext) =>
      callService(c, ctx, { method: 'GET', path: '/preferences/me', schema: NotificationPreferencesDto }),
    putMyPreferences: (ctx: CallContext, body: In<typeof PutPreferencesBody>) =>
      callService(c, ctx, { method: 'PUT', path: '/preferences/me', json: body, schema: NotificationPreferencesDto }),
    /** Registers this browser's push subscription for the caller (T701). 204. */
    subscribePush: (ctx: CallContext, body: In<typeof PushSubscriptionBody>) =>
      callService(c, ctx, { method: 'POST', path: '/push-subscriptions', json: body }),
    /** Removes one of the caller's push subscriptions by endpoint (T701). 204. */
    unsubscribePush: (ctx: CallContext, body: In<typeof DeletePushSubscriptionBody>) =>
      callService(c, ctx, { method: 'DELETE', path: '/push-subscriptions', json: body }),
  };
}

export type NotificationsClient = ReturnType<typeof notificationsClient>;
