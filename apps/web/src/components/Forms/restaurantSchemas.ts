// Shared zod schemas for owner forms. Used by the client forms (form-level shape) and by the Server Actions
// (input shape with trimming, empty-to-null and defaults). Not a 'use server' module: schemas are plain values.
import { CuisineType, MAX_CUISINE_TYPES, MAX_PLACE_PHOTOS, TOWN_CODES } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { z } from 'zod';
import { locationIssues, parseCoordinate, type LocationInput } from '../../lib/location';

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

const locMsg = esPR.location.validation;
const LOCATION_KEYS = ['addressLine', 'addressLine2', 'zipCode', 'latitude', 'longitude'] as const;

/**
 * T1500: a full address (address line + PR ZIP) or a pin inside Puerto Rico, or both (lib/location). Each problem is
 * reported on its field.
 */
function checkLocation(value: LocationInput, ctx: z.RefinementCtx) {
  for (const issue of locationIssues(value)) {
    ctx.addIssue({ code: 'custom', path: [issue.field], message: locMsg[issue.code] });
  }
}

/** A typed or pasted coordinate: '' → null, a number rounded to 6 decimals (the column's scale); junk → NaN (refused). */
const coordinateInput = z
  .union([z.number(), z.string().max(40)])
  .nullish()
  .transform((value) => {
    if (value === undefined) return undefined;
    const n = parseCoordinate(value);
    return n === null || Number.isNaN(n) ? n : Math.round(n * 1e6) / 1e6;
  });

/** Form-level shape: strings only, so the react-hook-form input type equals the output type. */
export const restaurantFormSchema = z
  .object({
    name: nameSchema,
    townCode: townCodeSchema,
    addressLine: z.string().trim().max(200, msg.addressLine),
    addressLine2: z.string().trim().max(120, locMsg.addressLine2),
    zipCode: z.string().trim().max(10, locMsg.zipCode),
    latitude: z.string().trim().max(40, locMsg.pinIncomplete),
    longitude: z.string().trim().max(40, locMsg.pinIncomplete),
    description: z.string().trim().max(1000, msg.description),
    tipPolicy: tipPolicySchema,
    tipNote: z.string().trim().max(280, msg.tipNote),
    isListed: z.boolean(),
    cuisineTypes: z.array(z.enum(CuisineType.options, { error: msg.cuisineTypes })).max(MAX_CUISINE_TYPES, msg.cuisineTypes),
  })
  .superRefine(checkLocation);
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

export const createRestaurantInputSchema = z
  .object({
    name: nameSchema,
    townCode: townCodeSchema,
    addressLine: optionalText(200, msg.addressLine),
    addressLine2: optionalText(120, locMsg.addressLine2),
    zipCode: optionalText(10, locMsg.zipCode),
    latitude: coordinateInput,
    longitude: coordinateInput,
    description: optionalText(1000, msg.description),
    tipPolicy: tipPolicySchema.default('INDIVIDUAL'),
    tipNote: optionalText(280, msg.tipNote),
    cuisineTypes: cuisineTypesSchema.default([]),
  })
  .superRefine(checkLocation);

export const updateRestaurantInputSchema = z
  .object({
    name: nameSchema,
    townCode: townCodeSchema,
    addressLine: optionalText(200, msg.addressLine),
    /** T1500: the location is saved as a whole; sending any of its five keys checks them together (absent = empty). */
    addressLine2: optionalText(120, locMsg.addressLine2),
    zipCode: optionalText(10, locMsg.zipCode),
    latitude: coordinateInput,
    longitude: coordinateInput,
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
  .partial()
  .superRefine((value, ctx) => {
    if (LOCATION_KEYS.some((key) => value[key] !== undefined)) checkLocation(value, ctx);
  });

export const createInviteInputSchema = z.object({
  role: z.enum(INVITE_ROLES, { error: msg.role }).default('STAFF'),
});
