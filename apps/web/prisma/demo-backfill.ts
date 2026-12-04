// Local demo only (scripts/demo): the seed writes Core rows without events, so the other services never hear about
// them. This enqueues the events a real run would have produced, from the current rows: core.restaurant.updated per
// restaurant, core.membership.activated per ACTIVE membership, core.user.phone_verified per verified user. The demo's
// scheduler drains the outbox and the local relay delivers them. Consumers dedupe by event id and aggregate version,
// so running it twice is harmless. Refuses production.
import 'dotenv/config';
import { createPrisma } from '../src/lib/db';
import { emitPhoneVerified, emitRestaurantUpdated } from '../src/server/events/core-events';
import { outboxFor } from '../src/server/events/outbox';

if (process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production') {
  throw new Error('Refusing to backfill a production environment');
}
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is missing');
const prisma = createPrisma(url);

async function main() {
  let n = 0;
  await prisma.$transaction(async (tx) => {
    const emit = outboxFor(prisma, tx);
    for (const r of await tx.restaurant.findMany()) {
      await emitRestaurantUpdated(emit, r);
      n++;
    }
    for (const m of await tx.membership.findMany({ where: { status: 'ACTIVE' }, include: { user: { select: { name: true } } } })) {
      await emit({
        type: 'core.membership.activated',
        tenantId: m.restaurantId,
        aggregateId: m.id,
        aggregateVersion: m.version,
        data: { membershipId: m.id, userId: m.userId, restaurantId: m.restaurantId, engagement: m.engagement, displayName: m.user.name, role: m.role },
      });
      n++;
    }
    for (const u of await tx.user.findMany({ where: { phoneNumberVerified: true, phoneNumber: { not: null } } })) {
      await emitPhoneVerified(emit, u.id, u.phoneNumber!, u.updatedAt);
      n++;
    }
  });
  console.warn(`demo backfill: enqueued ${n} events`);
}

main()
  .catch((e: unknown) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
