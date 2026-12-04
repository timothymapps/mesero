// Scheduled: publishes committed Marketplace outbox events to the bus. CRON_SECRET bearer; fails closed.
import { drainOutbox, outboxDrainRoute } from '@mesero/events';
import { db } from '../../../../../lib/db';
import { env } from '../../../../../lib/env';
import { marketplaceEventsDb } from '../../../../../lib/events';
import { createBus } from '../../../../../server/events/bus';

export const dynamic = 'force-dynamic';

const handler = outboxDrainRoute({
  cronSecret: () => env().CRON_SECRET,
  drain: () => drainOutbox({ db: marketplaceEventsDb(db()), bus: createBus(env()) }),
});

export const GET = handler;
export const POST = handler;
