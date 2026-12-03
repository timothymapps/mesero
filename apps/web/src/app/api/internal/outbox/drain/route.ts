// Scheduled: publishes committed outbox events to the bus (T211). CRON_SECRET bearer; fails closed.
import { drainOutbox, outboxDrainRoute } from '@mesero/events';
import { db } from 'lib/db';
import { env } from 'lib/env';
import { createBus } from '../../../../../server/events/bus';
import { coreEventsDb } from '../../../../../server/events/outbox';

export const dynamic = 'force-dynamic';

const handler = outboxDrainRoute({
  cronSecret: () => env().CRON_SECRET,
  drain: () => drainOutbox({ db: coreEventsDb(db()), bus: createBus(env()) }),
});

export const GET = handler;
export const POST = handler;
