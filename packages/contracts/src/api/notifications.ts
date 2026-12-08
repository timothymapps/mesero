import { z } from 'zod';
import { Channel } from '../enums';
import { IsoDateTime, PageQuery } from '../common';

export const NotificationPreferencesDto = z.object({
  channels: z.partialRecord(Channel, z.boolean()), // partial, as in zod 3 (an enum-keyed z.record is exhaustive in zod 4)
  quietHours: z
    .object({ startMinute: z.number().int().min(0).max(1439), endMinute: z.number().int().min(0).max(1439) })
    .nullable(),
  smsOptedOut: z.boolean(),
});
export const PutPreferencesBody = NotificationPreferencesDto.omit({ smsOptedOut: true });

export const PushSubscriptionBody = z.object({
  endpoint: z.string().url(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});
export const DeletePushSubscriptionBody = z.object({ endpoint: z.string().url() });

/**
 * T1822: one past notification of the caller (GET /deliveries/me), one entry per event whatever the channels.
 * `title`/`body` are the rendered message (never a phone); `url` is an app path or null.
 */
export const NotificationItemDto = z.object({
  id: z.string(),
  eventId: z.string(),
  template: z.string(),
  title: z.string(),
  body: z.string(),
  url: z.string().nullable(),
  createdAt: IsoDateTime,
  /** Newer than the caller's last "seen" mark (POST /deliveries/me/seen). */
  unread: z.boolean(),
});
/** Newest first, keyset-paginated; `unreadCount` counts unread entries across all pages. */
export const NotificationInboxDto = z.object({
  items: z.array(NotificationItemDto),
  nextCursor: z.string().nullable(),
  unreadCount: z.number().int().min(0),
});
export const NotificationInboxQuery = PageQuery.extend({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
/** Marks every entry created at or before `upTo` (the newest one the caller saw) as read. */
export const MarkNotificationsSeenBody = z.object({ upTo: IsoDateTime });

export type NotificationItemDto = z.infer<typeof NotificationItemDto>;
export type NotificationInboxDto = z.infer<typeof NotificationInboxDto>;
export type NotificationPreferencesDto = z.infer<typeof NotificationPreferencesDto>;
export type PushSubscriptionBody = z.infer<typeof PushSubscriptionBody>;
