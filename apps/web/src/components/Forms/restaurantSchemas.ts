// Shared zod schemas for owner forms. Used by the client forms (form-level shape) and by the Server Actions
// (input shape with trimming, empty-to-null and defaults). Not a 'use server' module: schemas are plain values.
import { CuisineType, MAX_CUISINE_TYPES, MAX_PLACE_PHOTOS, TOWN_CODES } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { z } from 'zod';

export const TIP_POLICIES = ['POOLED', 'INDIVIDUAL', 'NONE'] as const;
export type TipPolicyValue = (typeof TIP_POLICIES)[number];

export const INVITE_ROLES = ['STAFF', 'MANAGER'] as const;
export type InviteRoleValue = (typeof INVITE_ROLES)[number];

const msg = esPR.owner.validation;

const townCodeSchema = z.enum(TOWN_CODES, { error: msg.townCode });
const tipPolicySchema = z.enum(TIP_POLICIES, { error: msg.tipPolicy });
const nameSchema = z.string().trim().min(2, msg.name).max(120, msg.name);
/** "Tipos de cocina" (T1700): optional, known codes only, at most 5; repeats are dropped. */
const cuisineTypesSchema = z
  .array(z.enum(CuisineType.options, { error: msg.cuisineTypes }))
  .max(MAX_CUISINE_TYPES, msg.cuisineTypes)
  .transform((list) => [...new Set(list)]);

/** Form-level shape: strings only, so the react-hook-form input type equals the output type. */
export const restaurantFormSchema = z.object({
  name: nameSchema,
  townCode: townCodeSchema,
  addressLine: z.string().trim().max(200, msg.addressLine),
  description: z.string().trim().max(1000, msg.description),
  tipPolicy: tipPolicySchema,
  tipNote: z.string().trim().max(280, msg.tipNote),
  isListed: z.boolean(),
  cuisineTypes: z.array(z.enum(CuisineType.options, { error: msg.cuisineTypes })).max(MAX_CUISINE_TYPES, msg.cuisineTypes),
});
export type RestaurantFormValues = z.infer<typeof restaurantFormSchema>;

/** Optional text: trimmed; empty or missing becomes null, but `undefined` (key absent) stays undefined for partial updates. */
function optionalText(max: number, message: string) {
  return z
    .string()
    .trim()
    .max(max, message)
    .nullish()
    .transform((value) => (value === undefined ? undefined : value ? value : null));
}

export const createRestaurantInputSchema = z.object({
  name: nameSchema,
  townCode: townCodeSchema,
  addressLine: optionalText(200, msg.addressLine),
  description: optionalText(1000, msg.description),
  tipPolicy: tipPolicySchema.default('INDIVIDUAL'),
  tipNote: optionalText(280, msg.tipNote),
  cuisineTypes: cuisineTypesSchema.default([]),
});

export const updateRestaurantInputSchema = z
  .object({
    name: nameSchema,
    townCode: townCodeSchema,
    addressLine: optionalText(200, msg.addressLine),
    description: optionalText(1000, msg.description),
    tipPolicy: tipPolicySchema,
    tipNote: optionalText(280, msg.tipNote),
    isListed: z.boolean(),
    cuisineTypes: cuisineTypesSchema,
    /** Shape only here; updateRestaurant applies the image host rule and the "own upload" check (T1104). */
    logoUrl: z.string().trim().min(1).max(2048).nullable(),
    /** T1701, shape only like logoUrl: up to 2 photos of the place (no repeats) and one menu photo. */
    placePhotoUrls: z
      .array(z.string().trim().min(1).max(2048))
      .max(MAX_PLACE_PHOTOS)
      .refine((urls) => new Set(urls).size === urls.length),
    menuUrl: z.string().trim().min(1).max(2048).nullable(),
  })
  .partial();

export const createInviteInputSchema = z.object({
  role: z.enum(INVITE_ROLES, { error: msg.role }).default('STAFF'),
});
