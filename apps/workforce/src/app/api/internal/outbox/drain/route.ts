// Scheduled: publishes committed Workforce outbox events to the bus. CRON_SECRET bearer; fails closed.
import { drainOutbox, outboxDrainRoute } from '@mesero/events';
import { db } from '../../../../../lib/db';
import { env } from '../../../../../lib/env';
import { workforceEventsDb } from '../../../../../lib/events';
import { createBus } from '../../../../../server/events/bus';

export const dynamic = 'force-dynamic';

const handler = outboxDrainRoute({
  cronSecret: () => env().CRON_SECRET,
  drain: () => drainOutbox({ db: workforceEventsDb(db()), bus: createBus(env()) }),
});

export const GET = handler;
export const POST = handler;
