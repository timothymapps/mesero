import { z } from 'zod';
import { Channel } from '../enums';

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

export type NotificationPreferencesDto = z.infer<typeof NotificationPreferencesDto>;
export type PushSubscriptionBody = z.infer<typeof PushSubscriptionBody>;
