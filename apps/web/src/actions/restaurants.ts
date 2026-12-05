'use server';

// Owner Server Actions. Identity always comes from the session; client-supplied ids are only
// restaurant/invite references, and authorization is checked against the database on every call.
import { randomInt } from 'node:crypto';
import { imageUrlSchema } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { revalidatePath } from 'next/cache';
import type { z } from 'zod';
import { db } from 'lib/db';
import { imagePolicy } from 'lib/images';
import { getSession } from 'lib/session';
import {
  createInviteInputSchema,
  createRestaurantInputSchema,
  updateRestaurantInputSchema,
} from '../components/Forms/restaurantSchemas';
import { AuthzError, requireOwner } from '../server/authz';
import { emitOwnerActivated, emitRestaurantUpdated } from '../server/events/core-events';
import { outboxFor } from '../server/events/outbox';
import { INVITE_TTL_DAYS, invitePath, newInviteToken } from '../server/invites/token';
import { uploadDeps } from '../server/uploads';
import { writeRestaurantLogo } from '../server/uploads/logo';
import { isOwnUploadOrExternal, retireImages, uploadImage } from '../server/uploads/service';
import { parseImageRouteUrl, uploadIdsOf } from '../server/uploads/urls';

export type ActionFailure = { ok: false; error: string; fieldErrors?: Record<string, string[]> };
export type ActionResult<T extends object = object> = ({ ok: true } & T) | ActionFailure;

const MAX_SLUG_ATTEMPTS = 3;
const SLUG_SUFFIX_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const DAY_MS = 24 * 60 * 60 * 1000;

function fail(error: string): ActionFailure {
  return { ok: false, error };
}

/** Client-supplied references (restaurant/invite ids) are only checked for shape; ownership is checked later. */
function parseId(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 100 ? value : null;
}

function invalid(error: z.ZodError): ActionFailure {
  // Top-level field -> messages (what zod 3's flatten().fieldErrors gave), built from the issues directly.
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (typeof field !== 'string') continue;
    (fieldErrors[field] ??= []).push(issue.message);
  }
  return { ok: false, error: esPR.owner.errors.invalid, fieldErrors };
}

/** Authz failures (no session, not a member, not an owner) all map to the same Spanish message. */
function authzFailure(error: unknown): ActionFailure {
  if (error instanceof AuthzError) return fail(esPR.owner.errors.forbidden);
  throw error;
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002';
}

/** Lowercase ascii, accents stripped, non-alphanumerics to '-', max 60 chars. */
function slugBase(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return base || 'restaurante';
}

function makeSlug(name: string): string {
  const suffix = Array.from({ length: 4 }, () => SLUG_SUFFIX_ALPHABET[randomInt(SLUG_SUFFIX_ALPHABET.length)] ?? '0').join('');
  return `${slugBase(name)}-${suffix}`;
}

export type CreateRestaurantResult = ActionResult<{ restaurantId: string; slug: string }>;

export async function createRestaurant(input: unknown): Promise<CreateRestaurantResult> {
  const user = await getSession();
  if (!user) return fail(esPR.owner.errors.signInRequired);

  const parsed = createRestaurantInputSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const data = parsed.data;

  for (let attempt = 1; attempt <= MAX_SLUG_ATTEMPTS; attempt++) {
    const slug = makeSlug(data.name);
    try {
      const prisma = db();
      const restaurant = await prisma.$transaction(async (tx) => {
        const created = await tx.restaurant.create({
          data: {
            name: data.name,
            slug,
            townCode: data.townCode,
            addressLine: data.addressLine ?? null,
            // T1500: private location (address and/or pin); never put in an event, a DTO or a log line.
            addressLine2: data.addressLine2 ?? null,
            zipCode: data.zipCode ?? null,
            latitude: data.latitude ?? null,
            longitude: data.longitude ?? null,
            description: data.description ?? null,
            tipPolicy: data.tipPolicy,
            tipNote: data.tipNote ?? null,
            cuisineTypes: data.cuisineTypes,
            isListed: false,
          },
        });
        const owner = await tx.membership.create({
          data: {
            userId: user.id,
            restaurantId: created.id,
            role: 'OWNER',
            status: 'ACTIVE',
            hiredAt: new Date(),
          },
        });
        await emitRestaurantUpdated(outboxFor(prisma, tx), created);
        await emitOwnerActivated(outboxFor(prisma, tx), owner, user.name);
        return created;
      });
      // The sidebar depends on the user's role (worker menu vs "Mi restaurante"), so the whole layout tree is
      // revalidated: the new owner membership shows at once, not on the next navigation (T1402).
      revalidatePath('/', 'layout');
      return { ok: true, restaurantId: restaurant.id, slug: restaurant.slug };
    } catch (error) {
      if (isUniqueViolation(error) && attempt < MAX_SLUG_ATTEMPTS) continue;
      if (isUniqueViolation(error)) return fail(esPR.owner.errors.generic);
      throw error;
    }
  }
  return fail(esPR.owner.errors.generic);
}

export async function updateRestaurant(restaurantId: unknown, input: unknown): Promise<ActionResult<{ restaurantId: string }>> {
  const id = parseId(restaurantId);
  if (!id) return fail(esPR.owner.errors.invalid);
  try {
    await requireOwner(id);
  } catch (error) {
    return authzFailure(error);
  }

  const parsed = updateRestaurantInputSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  // logoUrl (T1100/T1104): the host list (IMAGE_URL_HOSTS) applies, and an uploaded logo must be this restaurant's own.
  const logoUrl = parsed.data.logoUrl;
  if (typeof logoUrl === 'string') {
    const allowed = imageUrlSchema(imagePolicy()).safeParse(logoUrl).success;
    if (!allowed || !(await isOwnUploadOrExternal(uploadDeps(), logoUrl, 'LOGO', id))) {
      return { ok: false, error: esPR.owner.errors.invalid, fieldErrors: { logoUrl: [esPR.owner.errors.invalid] } };
    }
  }
  // placePhotoUrls / menuUrl (T1701): the same two rules per image, for their own kinds.
  const { placePhotoUrls, menuUrl } = parsed.data;
  for (const [field, kind, urls] of [
    ['placePhotoUrls', 'PLACE', placePhotoUrls ?? []],
    ['menuUrl', 'MENU', menuUrl ? [menuUrl] : []],
  ] as const) {
    for (const url of urls) {
      const allowed = imageUrlSchema(imagePolicy()).safeParse(url).success;
      if (!allowed || !(await isOwnUploadOrExternal(uploadDeps(), url, kind, id))) {
        return { ok: false, error: esPR.owner.errors.invalid, fieldErrors: { [field]: [esPR.owner.errors.invalid] } };
      }
    }
  }

  const prisma = db();
  await prisma.$transaction(async (tx) => {
    const updated = await tx.restaurant.update({
      where: { id },
      data: { ...parsed.data, version: { increment: 1 } },
    });
    await emitRestaurantUpdated(outboxFor(prisma, tx), updated);
  });
  if (logoUrl !== undefined) {
    // Uploads other than the one now in use (if any) are deleted.
    const deps = uploadDeps();
    const kept = logoUrl ? keptUploadId(logoUrl, deps.origin) : null;
    await retireImages(deps, 'LOGO', id, kept);
  }
  if (placePhotoUrls !== undefined || menuUrl !== undefined) {
    // T1701: every upload still listed is kept; the others of that kind are deleted.
    const deps = uploadDeps();
    if (placePhotoUrls !== undefined) await retireImages(deps, 'PLACE', id, uploadIdsOf(placePhotoUrls, 'PLACE', deps.origin));
    if (menuUrl !== undefined) await retireImages(deps, 'MENU', id, uploadIdsOf([menuUrl], 'MENU', deps.origin));
  }
  revalidatePath(`/restaurants/${id}/settings`);
  revalidatePath('/restaurants');
  return { ok: true, restaurantId: id };
}

/** The upload id when `logoUrl` is one of this app's logo URLs (already checked to be the restaurant's own). */
function keptUploadId(logoUrl: string, origin: string): string | null {
  const ref = parseImageRouteUrl(logoUrl, origin);
  return ref?.kind === 'LOGO' ? ref.id : null;
}

export type LogoResult = ActionResult<{ logoUrl: string | null }>;

/** Upload failures as the Spanish text the settings page shows. */
function logoFailure(code: string): ActionFailure {
  const errors: Record<string, string | undefined> = esPR.owner.logo.errors;
  return fail((Object.prototype.hasOwnProperty.call(errors, code) ? errors[code] : undefined) ?? esPR.owner.logo.errors.generic);
}

/**
 * "Logo" on restaurant settings (T1104). OWNER only. The form sends one file (`logo`): checked (type by magic bytes,
 * at most 2 MB), re-encoded to 512 px WebP, stored privately; the restaurant then holds the app's own image URL
 * (Core update + `core.restaurant.updated`), and the previous logo's blob is deleted.
 */
export async function uploadRestaurantLogo(restaurantId: unknown, form: FormData): Promise<LogoResult> {
  const id = parseId(restaurantId);
  if (!id) return fail(esPR.owner.errors.invalid);
  let userId: string;
  try {
    const { user } = await requireOwner(id);
    userId = user.id;
  } catch (error) {
    return authzFailure(error);
  }
  if (!(form instanceof FormData)) return logoFailure('NO_FILE');

  const prisma = db();
  const result = await uploadImage(uploadDeps(), {
    kind: 'LOGO',
    subjectId: id,
    userId,
    file: form.get('logo'),
    save: async (url) => {
      await writeRestaurantLogo(prisma, id, url);
      return { ok: true };
    },
  });
  if (!result.ok) return logoFailure(result.code);
  revalidatePath(`/restaurants/${id}/settings`);
  return { ok: true, logoUrl: result.url };
}

/** "Quitar logo" (T1104). OWNER only; the uploaded logo's blob is deleted too. */
export async function removeRestaurantLogo(restaurantId: unknown): Promise<LogoResult> {
  const id = parseId(restaurantId);
  if (!id) return fail(esPR.owner.errors.invalid);
  try {
    await requireOwner(id);
  } catch (error) {
    return authzFailure(error);
  }
  await writeRestaurantLogo(db(), id, null);
  await retireImages(uploadDeps(), 'LOGO', id, null);
  revalidatePath(`/restaurants/${id}/settings`);
  return { ok: true, logoUrl: null };
}

export type CreateInviteResult = ActionResult<{ inviteId: string; url: string; expiresAt: Date }>;

export async function createInvite(restaurantId: unknown, input: unknown): Promise<CreateInviteResult> {
  const id = parseId(restaurantId);
  if (!id) return fail(esPR.owner.errors.invalid);
  let actorId: string;
  try {
    const { user } = await requireOwner(id);
    actorId = user.id;
  } catch (error) {
    return authzFailure(error);
  }

  const parsed = createInviteInputSchema.safeParse(input ?? {});
  if (!parsed.success) return invalid(parsed.error);

  const { token, tokenHash } = newInviteToken();
  const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * DAY_MS);
  const invite = await db().invite.create({
    data: {
      restaurantId: id,
      role: parsed.data.role,
      tokenHash,
      expiresAt,
      createdByUserId: actorId,
    },
    select: { id: true },
  });
  revalidatePath(`/restaurants/${id}/invites`);
  return { ok: true, inviteId: invite.id, url: invitePath(token), expiresAt };
}

export async function revokeInvite(restaurantId: unknown, inviteId: unknown): Promise<ActionResult> {
  const id = parseId(restaurantId);
  const invite = parseId(inviteId);
  if (!id || !invite) return fail(esPR.owner.errors.invalid);
  try {
    await requireOwner(id);
  } catch (error) {
    return authzFailure(error);
  }

  const result = await db().invite.updateMany({
    where: { id: invite, restaurantId: id, status: 'OPEN' },
    data: { status: 'REVOKED' },
  });
  if (result.count === 0) return fail(esPR.owner.errors.inviteNotFound);
  revalidatePath(`/restaurants/${id}/invites`);
  return { ok: true };
}
