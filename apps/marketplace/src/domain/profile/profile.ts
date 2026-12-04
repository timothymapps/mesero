// Worker profile domain (T602). The owner view is WorkerProfileDto; the public view is WorkerCardDto, which never
// carries a phone number, an email or a surname. Both views are built by explicit field picking, never by spreading the row.
import type { PutProfileBody, TownCode, WorkerCardDto, WorkerProfileDto } from '@mesero/contracts';
import type { PrismaClient, WorkerProfile } from '../../generated/prisma/client';
import { MarketplaceError } from '../../server/errors';

export type WorkerProfileRow = WorkerProfile;
type Windows = NonNullable<WorkerCardDto['availability']>['windows'];

/** Owner view: everything the worker edits, plus the read-only verification flag and rating. */
export function toProfileDto(row: WorkerProfileRow): WorkerProfileDto {
  return {
    userId: row.userId,
    firstName: row.firstName,
    lastInitial: row.lastInitial,
    bio: row.bio,
    photoUrl: row.photoUrl,
    positions: row.positions,
    // The DB column is text[] with no enum; the codes are validated on write (PutProfileBody) against TOWN_CODES.
    townCodes: row.townCodes as TownCode[],
    preferredDays: row.preferredDays,
    preferredBands: row.preferredBands,
    maxHoursPerWeek: row.maxHoursPerWeek,
    minHourlyCents: row.minHourlyCents,
    minShiftMinutes: row.minShiftMinutes,
    maxShiftMinutes: row.maxShiftMinutes,
    discoverable: row.discoverable,
    phoneVerified: row.phoneVerified,
    ratingAvg: row.ratingAvg,
    ratingCount: row.ratingCount,
  };
}

/**
 * Public view for search results. `availability` is present only when `windows` is passed.
 * Shows the first name and the last initial only.
 */
export function toWorkerCard(row: WorkerProfileRow, windows?: Windows): WorkerCardDto {
  const card: WorkerCardDto = {
    userId: row.userId,
    firstName: row.firstName,
    lastInitial: row.lastInitial,
    photoUrl: row.photoUrl,
    positions: row.positions,
    townCodes: row.townCodes as TownCode[],
    ratingAvg: row.ratingAvg,
    ratingCount: row.ratingCount,
    phoneVerified: row.phoneVerified,
  };
  if (windows !== undefined) card.availability = { windows: windows.map((w) => ({ startAt: w.startAt, endAt: w.endAt })) };
  return card;
}

/** The caller's own profile. NOT_FOUND until the first PUT. */
export async function getMyProfile(prisma: PrismaClient, userId: string): Promise<WorkerProfileDto> {
  const row = await prisma.workerProfile.findUnique({ where: { userId } });
  if (!row) throw new MarketplaceError('NOT_FOUND');
  return toProfileDto(row);
}

const uniqSorted = <T extends string | number>(values: readonly T[]): T[] =>
  [...new Set(values)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/**
 * Creates or replaces the caller's profile. The body cannot set phoneVerified, ratings or userId: they are
 * picked out explicitly and are not part of PutProfileBody. Upsert by userId.
 */
export async function putMyProfile(prisma: PrismaClient, userId: string, body: PutProfileBody): Promise<WorkerProfileDto> {
  if (body.minShiftMinutes != null && body.maxShiftMinutes != null && body.minShiftMinutes > body.maxShiftMinutes) {
    throw new MarketplaceError('VALIDATION', 'minShiftMinutes must be <= maxShiftMinutes');
  }
  const bio = body.bio?.trim() ? body.bio.trim() : null;
  const data = {
    firstName: body.firstName.trim(),
    lastInitial: body.lastInitial.trim(),
    bio,
    positions: uniqSorted(body.positions),
    townCodes: uniqSorted(body.townCodes),
    preferredDays: uniqSorted(body.preferredDays),
    preferredBands: uniqSorted(body.preferredBands),
    maxHoursPerWeek: body.maxHoursPerWeek ?? null,
    minHourlyCents: body.minHourlyCents ?? null,
    minShiftMinutes: body.minShiftMinutes ?? null,
    maxShiftMinutes: body.maxShiftMinutes ?? null,
    discoverable: body.discoverable,
  };
  // photoUrl: undefined keeps the stored value on update and is null on create; an explicit null clears it.
  const row = await prisma.workerProfile.upsert({
    where: { userId },
    create: { ...data, userId, photoUrl: body.photoUrl ?? null },
    update: body.photoUrl === undefined ? data : { ...data, photoUrl: body.photoUrl },
  });
  return toProfileDto(row);
}
