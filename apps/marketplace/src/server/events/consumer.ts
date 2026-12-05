// Inbound events (T601). Every delivery runs through consumeOnce: a redelivered event id is 'duplicate', and an
// event not newer than one already applied for the same aggregate is 'stale' and changes nothing.
//
// core.restaurant.updated → RestaurantPublic (aggregate = restaurant). Only the public face: name, slug, town,
//   description, logo, tip policy + note, cuisine types (T1700; an event without them leaves the stored list, [] for
//   a new row), listed flag. Ratings are Marketplace's own and are never overwritten.
//   The logo is stored only when it passes the image URL rule (T1100); otherwise null, so the gig board never
//   renders an arbitrary third-party image. The photos of the place and the menu (T1701) follow the same rule.
//   Like cuisine types, an event from a Core before T1701 (fields absent) leaves the stored photos and menu as they
//   are ([] / null for a new row), so an old instance mid-deploy cannot wipe them.
// payments.charge.failed / succeeded → PaymentHold (posting suspension); payments.payout.created → match PAID.
// calendar.availability.updated → WorkerAvailability (aggregate = user). The event carries the full state: the
//   restaurants the worker shares availability with and the concrete windows. Rows for restaurants no longer
//   shared are deleted, so search never sees availability that was withdrawn.
//   The same event also replaces WorkerOwnAvailability (T1400): the worker's own windows, shared or not, read only
//   by the worker's own recommendations.
import { consumeOnce, type ConsumeResult } from '@mesero/events';
import { EVENT_PAYLOADS, safeImageUrl, safeImageUrls, type EventEnvelope, type ImageUrlPolicy } from '@mesero/contracts';
import type { Prisma, PrismaClient } from '../../generated/prisma/client';
import { marketplaceEventsDb } from '../../lib/events';

type Tx = Prisma.TransactionClient;

/** Applies one event: 'processed' | 'duplicate' | 'stale', or 'ignored' for types Marketplace does not consume. */
export async function handleEvent(prisma: PrismaClient, event: EventEnvelope, images: ImageUrlPolicy): Promise<ConsumeResult | 'ignored'> {
  if (event.type === 'core.restaurant.updated') {
    const r = EVENT_PAYLOADS['core.restaurant.updated'].parse(event.data);
    const sanitized = {
      ...r,
      logoUrl: safeImageUrl(r.logoUrl, images),
      // undefined (field absent) is kept as undefined: "leave as stored" in upsertRestaurant.
      placePhotoUrls: r.placePhotoUrls === undefined ? undefined : safeImageUrls(r.placePhotoUrls, images),
      menuUrl: r.menuUrl === undefined ? undefined : safeImageUrl(r.menuUrl, images),
    };
    return consumeOnce(marketplaceEventsDb(prisma), event, (tx) => upsertRestaurant(tx, sanitized));
  }
  if (event.type === 'calendar.availability.updated') {
    const a = EVENT_PAYLOADS['calendar.availability.updated'].parse(event.data);
    return consumeOnce(marketplaceEventsDb(prisma), event, (tx) => replaceAvailability(tx, a, event.aggregateVersion));
  }
  // Payments (T803). Aggregate = the payment, so a late charge.failed after charge.succeeded is 'stale'.
  if (event.type === 'payments.charge.failed') {
    const c = EVENT_PAYLOADS['payments.charge.failed'].parse(event.data);
    return consumeOnce(marketplaceEventsDb(prisma), event, async (tx) => {
      await tx.paymentHold.upsert({ where: { matchId: c.matchId }, create: { matchId: c.matchId, restaurantId: c.restaurantId }, update: {} });
    });
  }
  if (event.type === 'payments.charge.succeeded') {
    const c = EVENT_PAYLOADS['payments.charge.succeeded'].parse(event.data);
    return consumeOnce(marketplaceEventsDb(prisma), event, async (tx) => {
      await tx.paymentHold.deleteMany({ where: { matchId: c.matchId } });
    });
  }
  if (event.type === 'payments.payout.created') {
    const p = EVENT_PAYLOADS['payments.payout.created'].parse(event.data);
    return consumeOnce(marketplaceEventsDb(prisma), event, async (tx) => {
      await tx.match.updateMany({ where: { id: p.matchId, status: 'COMPLETED' }, data: { status: 'PAID', version: { increment: 1 } } });
    });
  }
  return 'ignored';
}

type RestaurantUpdated = ReturnType<(typeof EVENT_PAYLOADS)['core.restaurant.updated']['parse']>;
type AvailabilityUpdated = ReturnType<(typeof EVENT_PAYLOADS)['calendar.availability.updated']['parse']>;

async function upsertRestaurant(tx: Tx, r: RestaurantUpdated): Promise<void> {
  const fields = {
    name: r.name,
    slug: r.slug,
    townCode: r.townCode,
    description: r.description,
    logoUrl: r.logoUrl,
    tipPolicy: r.tipPolicy,
    tipNote: r.tipNote,
    isListed: r.isListed,
    version: r.version,
  };
  // A slug freed by another restaurant's rename may still be held here if that rename has not arrived yet.
  // Park the stale holder's slug on its own id (unique, never a real slug) so this upsert cannot fail forever;
  // the holder's own update restores its real slug when it arrives.
  // (Unqualified table: consumeOnce's transaction pins search_path to this client's schema.)
  await tx.$executeRaw`UPDATE restaurant_public SET slug = '~' || restaurant_id || '~'
    WHERE slug = ${r.slug} AND restaurant_id <> ${r.restaurantId}`;
  await tx.restaurantPublic.upsert({
    where: { restaurantId: r.restaurantId },
    // Fields added after the first release (cuisineTypes T1700, placePhotoUrls/menuUrl T1701) may be absent in an
    // event from an older Core. A new row starts empty; an existing row keeps what it has, so a late old-format
    // event cannot wipe values a newer event already set.
    create: {
      restaurantId: r.restaurantId,
      ...fields,
      cuisineTypes: r.cuisineTypes ?? [],
      placePhotoUrls: [...(r.placePhotoUrls ?? [])],
      menuUrl: r.menuUrl ?? null,
    },
    update: {
      ...fields,
      ...(r.cuisineTypes === undefined ? {} : { cuisineTypes: r.cuisineTypes }),
      ...(r.placePhotoUrls === undefined ? {} : { placePhotoUrls: [...r.placePhotoUrls] }),
      ...(r.menuUrl === undefined ? {} : { menuUrl: r.menuUrl }),
    },
  });
}

async function replaceAvailability(tx: Tx, a: AvailabilityUpdated, version: number): Promise<void> {
  // Own row. An event from a Calendar without `ownWindows` (before T1400) still carries the worker's full stated
  // windows in `windows` (it never filtered them per restaurant), so those are the worker's own windows too.
  const ownWindows = (a.ownWindows ?? a.windows).map((w) => ({ startAt: w.startAt, endAt: w.endAt }));
  await tx.workerOwnAvailability.upsert({
    where: { userId: a.userId },
    create: { userId: a.userId, windows: ownWindows, version },
    update: { windows: ownWindows, version },
  });

  const shared = [...new Set(a.sharedWith)];
  await tx.workerAvailability.deleteMany({ where: { userId: a.userId, restaurantId: { notIn: shared } } });
  const windows = a.windows.map((w) => ({ startAt: w.startAt, endAt: w.endAt }));
  for (const restaurantId of shared) {
    await tx.workerAvailability.upsert({
      where: { userId_restaurantId: { userId: a.userId, restaurantId } },
      create: { userId: a.userId, restaurantId, windows, version },
      update: { windows, version },
    });
  }
}
