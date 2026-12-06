import { z } from 'zod';
import { Id, IsoDateTime, PageQuery, RateCents, startBeforeEnd, Version } from '../common';
import { Engagement, MembershipStatus, PositionCode, RequestStatus, ShiftSource, ShiftStatus } from '../enums';

const Note = z.string().max(500);

export const ShiftDto = z.object({
  id: Id,
  restaurantId: Id,
  staffId: Id.nullable(),
  userId: Id.nullable(),
  staffName: z.string().nullable(),
  positionId: Id,
  positionCode: PositionCode,
  startAt: IsoDateTime,
  endAt: IsoDateTime,
  status: ShiftStatus,
  source: ShiftSource,
  hourlyRateCents: RateCents.nullable(),
  note: Note.nullable(),
  version: Version,
});

export const ListShiftsQuery = PageQuery.extend({
  restaurantId: Id,
  from: IsoDateTime,
  to: IsoDateTime,
  staffId: Id.optional(),
  status: ShiftStatus.optional(),
  open: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

export const CreateShiftBody = z
  .object({
    restaurantId: Id,
    positionId: Id,
    startAt: IsoDateTime,
    endAt: IsoDateTime,
    staffId: Id.optional(),
    source: ShiftSource.default('SCHEDULE'),
    hourlyRateCents: RateCents.optional(),
    note: Note.optional(),
  })
  .superRefine(startBeforeEnd)
  .superRefine((v, ctx) => {
    if (v.source === 'GIG' && v.hourlyRateCents === undefined) {
      ctx.addIssue({ code: 'custom', path: ['hourlyRateCents'], message: 'required for GIG' });
    }
  });

export const PatchShiftBody = z
  .object({
    version: Version,
    startAt: IsoDateTime.optional(),
    endAt: IsoDateTime.optional(),
    positionId: Id.optional(),
    note: Note.nullable().optional(),
  })
  .superRefine(startBeforeEnd);

export const AssignShiftBody = z.union([
  z.object({ version: Version, staffId: Id }).strict(),
  z.object({ version: Version, userId: Id }).strict(),
]);
export const UnassignShiftBody = z.object({ version: Version });
/**
 * Marketplace → Workforce only (T609): put a booked marketplace worker on an open GIG shift. The worker is not a
 * member of the restaurant; Workforce keeps a non-ACTIVE `BOOKING` staff_ref for them so they can never be
 * scheduled on anything else.
 */
export const BookGigShiftBody = z.object({ userId: Id, displayName: z.string().trim().min(1).max(80) }).strict();
/**
 * Marketplace → Workforce only (T1505): an open SCHEDULE shift becomes the shift of a gig posting (source GIG, the
 * owner's rate). DELETE on the same path puts it back as an open SCHEDULE shift when the posting is cancelled.
 */
export const PostShiftAsGigBody = z.object({ hourlyRateCents: RateCents, note: Note.optional() }).strict();
export const PublishShiftsBody = z.object({ restaurantId: Id, from: IsoDateTime, to: IsoDateTime });
export const PublishShiftsResult = z.object({ published: z.array(ShiftDto) });

export const StaffDto = z.object({
  staffId: Id,
  userId: Id,
  displayName: z.string(),
  engagement: Engagement,
  status: MembershipStatus,
});
export const ListStaffQuery = z.object({ restaurantId: Id, status: MembershipStatus.optional() });
export const StaffList = z.object({ items: z.array(StaffDto) });

export const PositionDto = z.object({
  id: Id,
  restaurantId: Id,
  code: PositionCode,
  name: z.string().max(60),
  /** Archived positions stay on their shifts but are hidden from the default list and refused for new shifts. */
  // Defaults to false so web accepts a response from a workforce deployed before T1000 (either deploy order works).
  archived: z.boolean().default(false),
});
export const CreatePositionBody = z.object({ restaurantId: Id, code: PositionCode, name: z.string().trim().min(1).max(60) });
/** PATCH /positions/{id}: rename and/or archive (true) or restore (false). At least one field. */
export const UpdatePositionBody = z
  .object({ name: z.string().trim().min(1).max(60).optional(), archived: z.boolean().optional() })
  .strict()
  .refine((b) => b.name !== undefined || b.archived !== undefined, { message: 'name or archived is required' });

export const ListPositionsQuery = z.object({
  restaurantId: Id,
  /** 'true' also returns archived positions (default: active only). */
  includeArchived: z.enum(['true', 'false']).default('false'),
});
export const PositionList = z.object({ items: z.array(PositionDto) });

export const HoursDto = z.object({
  items: z.array(
    z.object({ staffId: Id, weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), scheduledMinutes: z.number().int().min(0) }),
  ),
});

export const HoursQuery = z.object({ restaurantId: Id, from: IsoDateTime, to: IsoDateTime, staffId: Id.optional() });

export const TimeOffDto = z.object({
  id: Id,
  restaurantId: Id,
  staffId: Id,
  startAt: IsoDateTime,
  endAt: IsoDateTime,
  reason: z.string().max(500).nullable(),
  status: RequestStatus,
});
export const CreateTimeOffBody = z
  .object({ restaurantId: Id, startAt: IsoDateTime, endAt: IsoDateTime, reason: z.string().max(500).optional() })
  .superRefine(startBeforeEnd);
export const DecisionBody = z.object({ decision: z.enum(['APPROVED', 'DENIED']) });

/** `from`/`to` (T1600, optional): only requests that overlap [from, to). */
export const ListTimeOffQuery = z.object({
  restaurantId: Id,
  status: RequestStatus.optional(),
  from: IsoDateTime.optional(),
  to: IsoDateTime.optional(),
});
export const TimeOffList = z.object({ items: z.array(TimeOffDto) });

export const SwapDto = z.object({
  id: Id,
  shiftId: Id,
  fromStaffId: Id,
  toStaffId: Id.nullable(),
  status: RequestStatus,
});
export const CreateSwapBody = z.object({ shiftId: Id, toStaffId: Id.optional() });
export const ListSwapsQuery = z.object({ restaurantId: Id, status: RequestStatus.optional() });
export const SwapList = z.object({ items: z.array(SwapDto) });

export type ShiftDto = z.infer<typeof ShiftDto>;
export type ListShiftsQuery = z.infer<typeof ListShiftsQuery>;
export type CreateShiftBody = z.infer<typeof CreateShiftBody>;
export type PatchShiftBody = z.infer<typeof PatchShiftBody>;
export type AssignShiftBody = z.infer<typeof AssignShiftBody>;
export type BookGigShiftBody = z.infer<typeof BookGigShiftBody>;
export type PostShiftAsGigBody = z.infer<typeof PostShiftAsGigBody>;
export type StaffDto = z.infer<typeof StaffDto>;
export type ListStaffQuery = z.infer<typeof ListStaffQuery>;
export type PublishShiftsResult = z.infer<typeof PublishShiftsResult>;
export type PositionDto = z.infer<typeof PositionDto>;
export type CreatePositionBody = z.infer<typeof CreatePositionBody>;
export type UpdatePositionBody = z.infer<typeof UpdatePositionBody>;
export type HoursDto = z.infer<typeof HoursDto>;
export type HoursQuery = z.infer<typeof HoursQuery>;
export type TimeOffDto = z.infer<typeof TimeOffDto>;
export type SwapDto = z.infer<typeof SwapDto>;
export type ListPositionsQuery = z.infer<typeof ListPositionsQuery>;
export type PositionList = z.infer<typeof PositionList>;
export type ListTimeOffQuery = z.infer<typeof ListTimeOffQuery>;
export type TimeOffList = z.infer<typeof TimeOffList>;
export type ListSwapsQuery = z.infer<typeof ListSwapsQuery>;
export type SwapList = z.infer<typeof SwapList>;
