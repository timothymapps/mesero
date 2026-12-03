import { createHash } from 'node:crypto';
import { base64url, jwtVerify } from 'jose';
import type { EventEnvelope, EventType } from '@mesero/contracts';
import type { EventBus } from './bus';

export interface Destination {
  /** Consumer service name, used in the deduplication id. */
  name: string;
  /** The consumer's `/api/internal/events` URL. */
  url: string;
}

export interface QStashBusOptions {
  token: string;
  routes: Partial<Record<EventType, readonly Destination[]>>;
  baseUrl?: string;
  fetch?: typeof fetch;
}

export class BusPublishError extends Error {
  readonly status: number;
  constructor(status: number, destination: string) {
    super(`QStash publish to ${destination} failed with status ${status}`);
    this.name = 'BusPublishError';
    this.status = status;
  }
}

/** Publishes each event to every destination routed for its type. */
export class QStashBus implements EventBus {
  private readonly opts: Required<Omit<QStashBusOptions, 'fetch'>> & { fetch: typeof fetch };

  constructor(opts: QStashBusOptions) {
    if (!opts.token) throw new TypeError('QStash token is required');
    this.opts = {
      token: opts.token,
      routes: opts.routes,
      baseUrl: (opts.baseUrl ?? 'https://qstash.upstash.io').replace(/\/$/, ''),
      fetch: opts.fetch ?? fetch,
    };
  }

  async publish(event: EventEnvelope): Promise<void> {
    const destinations = this.opts.routes[event.type as EventType] ?? [];
    const body = JSON.stringify(event);
    for (const dest of destinations) {
      const res = await this.opts.fetch(`${this.opts.baseUrl}/v2/publish/${dest.url}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.opts.token}`,
          'content-type': 'application/json',
          // Same id per (event, consumer): a re-drain after a partial failure is deduplicated by QStash.
          'upstash-deduplication-id': `${event.id}.${dest.name}`,
        },
        body,
      });
      if (!res.ok) throw new BusPublishError(res.status, dest.name);
    }
  }
}

export class QStashSignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QStashSignatureError';
  }
}

export interface VerifyQStashOptions {
  signature: string | null;
  body: string;
  currentSigningKey: string;
  nextSigningKey: string;
  /** When given, the token's `sub` must equal this URL. */
  url?: string;
  currentDate?: Date;
}

/** Verifies the `Upstash-Signature` header (HS256 JWT over the body hash). Tries current, then next key. */
export async function verifyQStashSignature(opts: VerifyQStashOptions): Promise<void> {
  if (!opts.signature) throw new QStashSignatureError('missing signature');
  const bodyHash = base64url.encode(createHash('sha256').update(opts.body).digest());
  for (const key of [opts.currentSigningKey, opts.nextSigningKey]) {
    if (!key) continue;
    try {
      const { payload } = await jwtVerify(opts.signature, new TextEncoder().encode(key), {
        algorithms: ['HS256'],
        issuer: 'Upstash',
        clockTolerance: 5,
        ...(opts.currentDate ? { currentDate: opts.currentDate } : {}),
      });
      if (opts.url !== undefined && payload.sub !== opts.url) throw new QStashSignatureError('wrong destination');
      const claimed = typeof payload.body === 'string' ? payload.body.replace(/=+$/, '') : '';
      if (claimed !== bodyHash) throw new QStashSignatureError('body hash mismatch');
      return;
    } catch (e) {
      if (e instanceof QStashSignatureError) throw e;
      // Signature/claims failed with this key: try the next one.
    }
  }
  throw new QStashSignatureError('invalid signature');
}
