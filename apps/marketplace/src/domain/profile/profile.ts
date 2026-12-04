// Worker profile domain (T602). The owner view is WorkerProfileDto; the public view is WorkerCardDto, which never
// carries a phone number, an email or a surname. Both views are built by explicit field picking, never by spreading the row.
// Photos (T1100): every view passes the stored photoUrl through the image policy (null when it fails the rule), and a
// write with a photo outside the policy is refused.
import {
  isAllowedImageUrl,
  safeImageUrl,
  type ImageUrlPolicy,
  type PutProfileBody,
  type TownCode,
  type WorkerCardDto,
  type WorkerProfileDto,
  type WorkerSummaryDto,
} from '@mesero/contracts';
import type { PrismaClient, WorkerProfile } from '../../generated/prisma/client';
import { MarketplaceError } from '../../server/errors';

export type WorkerProfileRow = WorkerProfile;
type Windows = NonNullable<WorkerCardDto['availability']>['windows'];

/** Owner view: everything the worker edits, plus the read-only verification flag and rating. */
export function toProfileDto(row: WorkerProfileRow, images: ImageUrlPolicy): WorkerProfileDto {
  return {
    userId: row.userId,
    firstName: row.firstName,
    lastInitial: row.lastInitial,
    bio: row.bio,
    photoUrl: safeImageUrl(row.photoUrl, images),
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
export function toWorkerCard(row: WorkerProfileRow, images: ImageUrlPolicy, windows?: Windows): WorkerCardDto {
  const card: WorkerCardDto = {
    userId: row.userId,
    firstName: row.firstName,
    lastInitial: row.lastInitial,
    photoUrl: safeImageUrl(row.photoUrl, images),
    positions: row.positions,
    townCodes: row.townCodes as TownCode[],
    ratingAvg: row.ratingAvg,
    ratingCount: row.ratingCount,
    phoneVerified: row.phoneVerified,
  };
  if (windows !== undefined) card.availability = { windows: windows.map((w) => ({ startAt: w.startAt, endAt: w.endAt })) };
  return card;
}

/** Restaurant view on its own offers and matches (WorkerSummaryDto): no towns, no verification flag, no availability. */
export function toWorkerSummary(row: WorkerProfileRow, images: ImageUrlPolicy): WorkerSummaryDto {
  return {
    userId: row.userId,
    firstName: row.firstName,
    lastInitial: row.lastInitial,
    photoUrl: safeImageUrl(row.photoUrl, images),
    positions: row.positions,
    ratingAvg: row.ratingAvg,
    ratingCount: row.ratingCount,
  };
}

/**
 * Worker summaries by user id, in one query (no N+1). Users without a profile are absent from the map. Ignores
 * `discoverable`: a worker who applied to (or was offered) a restaurant's gig is shown to that restaurant.
 */
export async function workerSummaries(
  prisma: PrismaClient,
  userIds: readonly string[],
  images: ImageUrlPolicy,
): Promise<Map<string, WorkerSummaryDto>> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return new Map();
  const rows = await prisma.workerProfile.findMany({ where: { userId: { in: ids } } });
  return new Map(rows.map((r) => [r.userId, toWorkerSummary(r, images)]));
}

/** The caller's own profile. NOT_FOUND until the first PUT. */
export async function getMyProfile(prisma: PrismaClient, userId: string, images: ImageUrlPolicy): Promise<WorkerProfileDto> {
  const row = await prisma.workerProfile.findUnique({ where: { userId } });
  if (!row) throw new MarketplaceError('NOT_FOUND');
  return toProfileDto(row, images);
}

const uniqSorted = <T extends string | number>(values: readonly T[]): T[] =>
  [...new Set(values)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/**
 * Creates or replaces the caller's profile. The body cannot set phoneVerified, ratings or userId: they are
 * picked out explicitly and are not part of PutProfileBody. Upsert by userId.
 */
export async function putMyProfile(
  prisma: PrismaClient,
  userId: string,
  body: PutProfileBody,
  images: ImageUrlPolicy,
): Promise<WorkerProfileDto> {
  if (body.photoUrl != null && !isAllowedImageUrl(body.photoUrl, images)) {
    throw new MarketplaceError('VALIDATION', 'photoUrl: image host is not allowed', { photoUrl: 'image host is not allowed' });
  }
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
  return toProfileDto(row, images);
}
