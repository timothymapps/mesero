import { z } from 'zod';
import { ImageUrl, imageUrlListIn, imageUrlListOut, MAX_PLACE_PHOTOS } from '../image-url';
import { CuisineTypes, Id, IsoDateTime, TipNote, TownCode, Version } from '../common';
import { Engagement, GrantReason, MembershipStatus, Role, TipPolicy } from '../enums';

/** POST /api/internal/contact-grants (caller: marketplace). */
export const CreateContactGrantBody = z.object({
  restaurantId: Id,
  workerUserId: Id,
  reason: z.literal(GrantReason.enum.BOOKING),
  sourceId: Id,
  expiresAt: IsoDateTime.optional(),
});
export const RevokeContactGrantBody = z.object({ grantId: Id, revoke: z.literal(true) });
export const ContactGrantBody = z.union([CreateContactGrantBody, RevokeContactGrantBody]);
export const ContactGrantDto = z.object({
  id: Id,
  restaurantId: Id,
  workerUserId: Id,
  reason: GrantReason,
  expiresAt: IsoDateTime.nullable(),
  revokedAt: IsoDateTime.nullable(),
});

/** GET /api/internal/memberships/{id} */
export const MembershipDto = z.object({
  id: Id,
  userId: Id,
  restaurantId: Id,
  role: Role,
  status: MembershipStatus,
  engagement: Engagement,
});

/** GET /api/internal/restaurants/{id}/public — never includes addressLine. */
export const RestaurantPublicDto = z.object({
  id: Id,
  name: z.string().min(1).max(120),
  slug: z.string().regex(/^[a-z0-9-]{2,80}$/),
  townCode: TownCode,
  description: z.string().max(2000).nullable(),
  logoUrl: z.string().url().nullable(),
  /** Up to 2 photos of the place and one menu photo (T1701), visible like the logo. Optional for older readers. */
  placePhotoUrls: imageUrlListOut(MAX_PLACE_PHOTOS).optional(),
  menuUrl: z.string().url().nullable().optional(),
  tipPolicy: TipPolicy,
  tipNote: TipNote.nullable(),
  /** "Tipos de cocina" (T1700). Defaults to [] for a reader that predates the field. */
  cuisineTypes: CuisineTypes.default([]),
  isListed: z.boolean(),
  version: Version,
});

/** Server Action input: updateRestaurant. */
export const UpdateRestaurantInput = z.object({
  restaurantId: Id,
  version: Version,
  name: z.string().trim().min(1).max(120).optional(),
  townCode: TownCode.optional(),
  addressLine: z.string().trim().max(200).nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
  tipPolicy: TipPolicy.optional(),
  tipNote: TipNote.nullable().optional(),
  isListed: z.boolean().optional(),
  cuisineTypes: CuisineTypes.optional(),
  /** Shape only here; Core applies the host list (IMAGE_URL_HOSTS) before saving. */
  logoUrl: ImageUrl.nullable().optional(),
  /** T1701: shape only, at most 2, no repeats; Core applies the host list and the "own upload" check. */
  placePhotoUrls: imageUrlListIn(MAX_PLACE_PHOTOS).optional(),
  menuUrl: ImageUrl.nullable().optional(),
});
export const CreateRestaurantInput = z.object({
  name: z.string().trim().min(1).max(120),
  townCode: TownCode,
  addressLine: z.string().trim().max(200).optional(),
  tipPolicy: TipPolicy.default('INDIVIDUAL'),
  tipNote: TipNote.optional(),
  cuisineTypes: CuisineTypes.default([]),
});

/** The ONLY response that may carry a phone number. Returned by the revealWorkerPhone action. */
export const ContactRevealDto = z.object({
  workerUserId: Id,
  displayName: z.string(),
  phoneE164: z.string().regex(/^\+[1-9]\d{6,14}$/),
  revealedAt: IsoDateTime,
});

export type CreateContactGrantBody = z.infer<typeof CreateContactGrantBody>;
export type ContactGrantBody = z.infer<typeof ContactGrantBody>;
export type ContactGrantDto = z.infer<typeof ContactGrantDto>;
export type MembershipDto = z.infer<typeof MembershipDto>;
export type RestaurantPublicDto = z.infer<typeof RestaurantPublicDto>;
export type UpdateRestaurantInput = z.infer<typeof UpdateRestaurantInput>;
export type CreateRestaurantInput = z.infer<typeof CreateRestaurantInput>;
export type ContactRevealDto = z.infer<typeof ContactRevealDto>;
