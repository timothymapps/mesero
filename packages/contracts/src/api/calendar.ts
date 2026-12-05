import { z } from 'zod';
import { Id, IsoDateTime, startBeforeEnd, TimeRange, Weekday } from '../common';

export const ReserveOccupancyBody = z
  .object({
    userId: Id,
    startAt: IsoDateTime,
    endAt: IsoDateTime,
    restaurantId: Id,
    ttlSeconds: z.number().int().min(1).max(600).optional(),
    /** Caller's own block for the same shift being moved; ignored by the overlap check and released on commit. */
    replacesReservationId: Id.optional(),
  })
  .superRefine(startBeforeEnd);
export const ReservationDto = z.object({ reservationId: Id, expiresAt: IsoDateTime });
export const CommitOccupancyBody = z.object({ shiftId: Id });

export const CheckManyBody = z.object({
  items: z
    .array(z.object({ userId: Id, startAt: IsoDateTime, endAt: IsoDateTime }).superRefine(startBeforeEnd))
    .min(1)
    .max(50),
});
/** No reasons: only free/busy. */
export const CheckManyDto = z.array(z.object({ userId: Id, free: z.boolean() }));

export const ImportResultDto = z.object({
  blockCount: z.number().int().min(0),
  rangeStart: IsoDateTime.nullable(),
  rangeEnd: IsoDateTime.nullable(),
});

const Timezone = z.string().min(1).max(64);
export const AvailabilityRuleInput = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('WEEKLY'),
      weekday: Weekday,
      startMinute: z.number().int().min(0).max(1439),
      endMinute: z.number().int().min(1).max(1440),
      timezone: Timezone.optional(),
    }),
    z.object({ kind: z.literal('ONE_OFF'), startAt: IsoDateTime, endAt: IsoDateTime }),
  ])
  .superRefine((r, ctx) => {
    if (r.kind === 'WEEKLY' && r.startMinute >= r.endMinute) {
      ctx.addIssue({ code: 'custom', path: ['endMinute'], message: 'endMinute must be after startMinute' });
    }
    if (r.kind === 'ONE_OFF') startBeforeEnd(r, ctx);
  });
export const PutAvailabilityBody = z.object({ rules: z.array(AvailabilityRuleInput).max(200) });
export const MyAvailabilityDto = z.object({
  rules: z.array(AvailabilityRuleInput),
  sharedWith: z.array(Id),
});
export const AvailabilityQuery = z.object({
  userId: Id,
  restaurantId: Id,
  from: IsoDateTime,
  to: IsoDateTime,
  freeOnly: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});
export const AvailabilityWindowsDto = z.object({ windows: z.array(TimeRange) });
/**
 * POST /availability/team (T1600): the owner's board reads, for one restaurant and range, what each listed person has
 * shared with that restaurant. Someone who has not shared gets `shared: false` and empty lists. `busy` is the time
 * taken elsewhere (other restaurants, gigs, imported calendars), merged, with no kind, place or name.
 */
export const TeamAvailabilityBody = z
  .object({
    restaurantId: Id,
    userIds: z.array(Id).min(1).max(100),
    startAt: IsoDateTime,
    endAt: IsoDateTime,
  })
  .superRefine(startBeforeEnd);
export const TeamAvailabilityDto = z.object({
  people: z.array(
    z.object({ userId: Id, shared: z.boolean(), windows: z.array(TimeRange), busy: z.array(TimeRange) }),
  ),
});
export const MyHoursDto = z.object({ weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), scheduledMinutes: z.number().int().min(0) });
/** Returned once by POST /feed-token. */
export const FeedTokenDto = z.object({ url: z.string().url() });

export type ReserveOccupancyBody = z.infer<typeof ReserveOccupancyBody>;
export type ReservationDto = z.infer<typeof ReservationDto>;
export type CheckManyBody = z.infer<typeof CheckManyBody>;
export type CheckManyDto = z.infer<typeof CheckManyDto>;
export type ImportResultDto = z.infer<typeof ImportResultDto>;
export type AvailabilityRuleInput = z.infer<typeof AvailabilityRuleInput>;
export type MyAvailabilityDto = z.infer<typeof MyAvailabilityDto>;
export type AvailabilityWindowsDto = z.infer<typeof AvailabilityWindowsDto>;
export type TeamAvailabilityBody = z.infer<typeof TeamAvailabilityBody>;
export type TeamAvailabilityDto = z.infer<typeof TeamAvailabilityDto>;
