import { createHash, timingSafeEqual } from 'node:crypto';
import { parseEvent, UnknownEventTypeError, type EventEnvelope } from '@mesero/contracts';
import type { DrainResult } from './outbox';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** True when the request carries `Authorization: Bearer <CRON_SECRET>` (what Vercel Schedules send). */
export function hasCronSecret(req: Request, secret: string | undefined): boolean {
  if (!secret) return false;
  const header = req.headers.get('authorization') ?? '';
  return safeEqual(header, `Bearer ${secret}`);
}

/**
 * Route handler for `/api/internal/outbox/drain`. Export it as both GET and POST.
 * Fails closed: if the secret is not configured, every call is rejected.
 */
export function outboxDrainRoute(opts: {
  cronSecret: () => string | undefined;
  drain: () => Promise<DrainResult>;
}): (req: Request) => Promise<Response> {
  return async (req) => {
    if (!hasCronSecret(req, opts.cronSecret())) {
      return json(401, { type: 'about:blank', title: 'Unauthenticated', status: 401, code: 'UNAUTHENTICATED' });
    }
    return json(200, await opts.drain());
  };
}

/**
 * Route handler for `/api/internal/events`. Verifies the transport (e.g. QStash signature) on the raw
 * body, validates the event against the contract, then hands it to `handle` (normally consumeOnce).
 * Unknown event types are acknowledged and ignored; handler errors return 500 so the bus retries.
 */
export function eventsIngestRoute(opts: {
  verify: (req: Request, rawBody: string) => Promise<void>;
  handle: (event: EventEnvelope) => Promise<string>;
}): (req: Request) => Promise<Response> {
  return async (req) => {
    const raw = await req.text();
    try {
      await opts.verify(req, raw);
    } catch {
      return json(401, { type: 'about:blank', title: 'Unauthenticated', status: 401, code: 'UNAUTHENTICATED' });
    }
    let event: EventEnvelope;
    try {
      event = parseEvent(JSON.parse(raw));
    } catch (e) {
      if (e instanceof UnknownEventTypeError) return json(200, { result: 'ignored' });
      return json(400, { type: 'about:blank', title: 'Invalid event', status: 400, code: 'VALIDATION' });
    }
    const result = await opts.handle(event);
    return json(200, { result });
  };
}
