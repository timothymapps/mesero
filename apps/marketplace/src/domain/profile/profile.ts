// Worker profile domain (T602). The owner view is WorkerProfileDto; the public view is WorkerCardDto, which never
// carries a phone number, an email or a surname. Both views are built by explicit field picking, never by spreading the row.
// Photos (T1100): every view passes the stored photoUrl through the image policy (null when it fails the rule), and a
// write with a photo outside the policy is refused. The gallery (T1701, up to 2 more photos) follows the same rule per
// image and is shown only where the main photo is.
// Every successful PUT (create or update) also enqueues marketplace.profile.updated in the same transaction (T1208),
// so Core can tell who has a worker profile without calling Marketplace.
import {
  isAllowedImageUrl,
  knownCuisineTypes,
  maskPhoneNumbers,
  safeImageUrl,
  safeImageUrls,
  type ImageUrlPolicy,
  type PutProfileBody,
  type TownCode,
  type WorkerCardDto,
  type WorkerProfileDto,
  type TeamWorkerSummaryDto,
  type WorkerSummaryDto,
} from '@mesero/contracts';
import { enqueue, prismaTx } from '@mesero/events';
import type { PrismaClient, WorkerProfile } from '../../generated/prisma/client';
import { marketplaceTx } from '../../lib/tx';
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
    galleryUrls: safeImageUrls(row.galleryUrls, images),
    positions: row.positions,
    // text[] like townCodes; validated on write (PutProfileBody), unknown codes dropped on read.
    cuisineTypes: knownCuisineTypes(row.cuisineTypes),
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
    galleryUrls: safeImageUrls(row.galleryUrls, images),
    positions: row.positions,
    cuisineTypes: knownCuisineTypes(row.cuisineTypes),
    townCodes: row.townCodes as TownCode[],
    ratingAvg: row.ratingAvg,
    ratingCount: row.ratingCount,
    phoneVerified: row.phoneVerified,
    bio: publicBio(row.bio),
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
    galleryUrls: safeImageUrls(row.galleryUrls, images),
    positions: row.positions,
    cuisineTypes: knownCuisineTypes(row.cuisineTypes),
    ratingAvg: row.ratingAvg,
    ratingCount: row.ratingCount,
    bio: publicBio(row.bio),
  };
}

/**
 * The bio as another user sees it (T1705 review). A bio stored before the no-phone rule may still carry a number: it is
 * masked here, so no card or summary ever shows one. The owner's own view (toProfileDto) keeps the text as written.
 */
export function publicBio(bio: string | null): string | null {
  return bio === null ? null : maskPhoneNumbers(bio);
}

/**
 * Team view (POST /workers/summaries, members only): the summary plus the scheduling preferences the owner's shift
 * suggestions use (T1601). Still no towns, rate minimum, verification flag or contact data.
 */
export function toTeamWorkerSummary(row: WorkerProfileRow, images: ImageUrlPolicy): TeamWorkerSummaryDto {
  return {
    ...toWorkerSummary(row, images),
    schedule: {
      preferredDays: row.preferredDays,
      preferredBands: row.preferredBands,
      maxHoursPerWeek: row.maxHoursPerWeek,
      minShiftMinutes: row.minShiftMinutes,
      maxShiftMinutes: row.maxShiftMinutes,
    },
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
  const rows = await profilesOf(prisma, userIds);
  return new Map(rows.map((r) => [r.userId, toWorkerSummary(r, images)]));
}

/** Team summaries (members only, T1705/T1601): like `workerSummaries`, plus the scheduling preferences. */
export async function teamWorkerSummaries(
  prisma: PrismaClient,
  userIds: readonly string[],
  images: ImageUrlPolicy,
): Promise<Map<string, TeamWorkerSummaryDto>> {
  const rows = await profilesOf(prisma, userIds);
  return new Map(rows.map((r) => [r.userId, toTeamWorkerSummary(r, images)]));
}

async function profilesOf(prisma: PrismaClient, userIds: readonly string[]): Promise<WorkerProfileRow[]> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return [];
  return prisma.workerProfile.findMany({ where: { userId: { in: ids } } });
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
  if (body.galleryUrls?.some((url) => !isAllowedImageUrl(url, images))) {
    throw new MarketplaceError('VALIDATION', 'galleryUrls: image host is not allowed', { galleryUrls: 'image host is not allowed' });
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
  const row = await marketplaceTx(prisma, async (tx) => {
    // photoUrl: undefined keeps the stored value on update and is null on create; an explicit null clears it.
    // galleryUrls (T1701): the same, with [] for "none" (order kept: it is the display order).
    // cuisineTypes: likewise, undefined keeps the stored list on update and is [] on create (T1700).
    const cuisineTypes = body.cuisineTypes === undefined ? undefined : [...new Set(body.cuisineTypes)];
    const saved = await tx.workerProfile.upsert({
      where: { userId },
      create: {
        ...data,
        userId,
        photoUrl: body.photoUrl ?? null,
        galleryUrls: [...(body.galleryUrls ?? [])],
        cuisineTypes: cuisineTypes ?? [],
      },
      update: {
        ...data,
        ...(body.photoUrl === undefined ? {} : { photoUrl: body.photoUrl }),
        ...(body.galleryUrls === undefined ? {} : { galleryUrls: [...body.galleryUrls] }),
        ...(cuisineTypes === undefined ? {} : { cuisineTypes }),
      },
    });
    await enqueue(prismaTx(tx), {
      type: 'marketplace.profile.updated',
      aggregateId: userId,
      aggregateVersion: profileVersion(saved.updatedAt),
      data: { userId, hasProfile: true, discoverable: saved.discoverable },
    });
    return saved;
  });
  return toProfileDto(row, images);
}

/**
 * Aggregate version for marketplace.profile.updated. worker_profile has no version column, so the version is the
 * row's updated_at in whole Unix seconds: it grows with every save and fits the outbox's int4 aggregate_version
 * (until 2038, like every other event's version column). Two saves in the same second share a version and Core
 * treats the second as stale; that loses nothing, because Core only records that the profile exists.
 */
export function profileVersion(updatedAt: Date): number {
  return Math.floor(updatedAt.getTime() / 1000);
}
