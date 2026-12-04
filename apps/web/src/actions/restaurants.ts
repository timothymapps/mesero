'use server';

// Owner Server Actions. Identity always comes from the session; client-supplied ids are only
// restaurant/invite references, and authorization is checked against the database on every call.
import { randomInt } from 'node:crypto';
import { esPR } from '@mesero/ui/i18n';
import { revalidatePath } from 'next/cache';
import type { z } from 'zod';
import { db } from 'lib/db';
import { getSession } from 'lib/session';
import {
  createInviteInputSchema,
  createRestaurantInputSchema,
  updateRestaurantInputSchema,
} from '../components/Forms/restaurantSchemas';
import { AuthzError, requireOwner } from '../server/authz';
import { emitRestaurantUpdated } from '../server/events/core-events';
import { outboxFor } from '../server/events/outbox';
import { INVITE_TTL_DAYS, invitePath, newInviteToken } from '../server/invites/token';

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
            description: data.description ?? null,
            tipPolicy: data.tipPolicy,
            tipNote: data.tipNote ?? null,
            isListed: false,
          },
        });
        await tx.membership.create({
          data: {
            userId: user.id,
            restaurantId: created.id,
            role: 'OWNER',
            status: 'ACTIVE',
            hiredAt: new Date(),
          },
        });
        await emitRestaurantUpdated(outboxFor(prisma, tx), created);
        return created;
      });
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

  const prisma = db();
  await prisma.$transaction(async (tx) => {
    const updated = await tx.restaurant.update({
      where: { id },
      data: { ...parsed.data, version: { increment: 1 } },
    });
    await emitRestaurantUpdated(outboxFor(prisma, tx), updated);
  });
  revalidatePath(`/restaurants/${id}/settings`);
  revalidatePath('/restaurants');
  return { ok: true, restaurantId: id };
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
