// Inbound events from QStash (T601). Signature verified (current + next key, subject = this URL); fails closed.
// restaurant.updated feeds RestaurantPublic, availability.updated feeds WorkerAvailability and
// WorkerOwnAvailability; every other type is acknowledged and ignored.
import { eventsIngestRoute, verifyQStashSignature } from '@mesero/events';
import { db } from '../../../../lib/db';
import { env } from '../../../../lib/env';
import { imagePolicy } from '../../../../lib/images';
import { handleEvent } from '../../../../server/events/consumer';

export const dynamic = 'force-dynamic';

export const POST = eventsIngestRoute({
  verify: async (req, body) => {
    const cfg = env();
    if (!cfg.QSTASH_CURRENT_SIGNING_KEY || !cfg.QSTASH_NEXT_SIGNING_KEY) throw new Error('QStash signing keys missing');
    await verifyQStashSignature({
      signature: req.headers.get('upstash-signature'),
      body,
      currentSigningKey: cfg.QSTASH_CURRENT_SIGNING_KEY,
      nextSigningKey: cfg.QSTASH_NEXT_SIGNING_KEY,
      url: `${cfg.APP_URL.replace(/\/$/, '')}/api/internal/events`,
    });
  },
  handle: (event) => handleEvent(db(), event, imagePolicy()),
});
