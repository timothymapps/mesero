// Twilio inbound SMS webhook (T702): STOP/START handling. The route passes the raw body and the signature; this
// module verifies X-Twilio-Signature (HMAC-SHA1 over the full URL plus the sorted form params, base64), applies
// the opt-out, and answers with the empty TwiML response. Nothing here echoes or logs the sender's number.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PrismaClient } from '../generated/prisma/client';

const STOP_WORDS = new Set(['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'PARAR']);
const START_WORDS = new Set(['START', 'YES', 'UNSTOP', 'INICIAR']);

/** The URL Twilio signs: the configured app origin, not whatever host the request arrived on. */
export function inboundUrl(appUrl: string): string {
  return `${appUrl.replace(/\/$/, '')}/api/internal/sms/inbound`;
}

/** Twilio's request signature: URL, then each param name and value appended in sorted name order. */
export function twilioSignature(authToken: string, url: string, params: URLSearchParams): string {
  let data = url;
  const names = [...new Set(params.keys())].sort();
  for (const name of names) {
    for (const value of params.getAll(name)) data += name + value;
  }
  return createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
}

/** Constant-time check of a signature header against the expected value. */
export function verifyTwilioSignature(authToken: string, url: string, params: URLSearchParams, header: string | null): boolean {
  if (!header) return false;
  const expected = Buffer.from(twilioSignature(authToken, url, params), 'utf8');
  const given = Buffer.from(header, 'utf8');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export type InboundOutcome = { status: 200 } | { status: 401 } | { status: 404 };

export interface InboundDeps {
  prisma: PrismaClient;
  provider: 'twilio' | 'console';
  authToken?: string;
  appUrl: string;
}

export interface InboundRequest {
  signature: string | null;
  /** The raw form-encoded body, exactly as received (the signature covers it). */
  body: string;
}

/** Applies one inbound message. 404 when no provider is configured; 401 for a missing token or bad signature. */
export async function handleSmsInbound(deps: InboundDeps, req: InboundRequest): Promise<InboundOutcome> {
  if (deps.provider !== 'twilio') return { status: 404 };
  if (!deps.authToken) return { status: 401 };
  const params = new URLSearchParams(req.body);
  if (!verifyTwilioSignature(deps.authToken, inboundUrl(deps.appUrl), params, req.signature)) return { status: 401 };

  const from = params.get('From');
  const keyword = (params.get('Body') ?? '').trim().toUpperCase();
  if (!from) return { status: 200 };
  if (STOP_WORDS.has(keyword)) {
    await deps.prisma.smsContact.updateMany({ where: { phoneE164: from }, data: { optedOut: true } });
  } else if (START_WORDS.has(keyword)) {
    await deps.prisma.smsContact.updateMany({ where: { phoneE164: from }, data: { optedOut: false } });
  }
  // Unknown numbers and other messages get the same empty answer, so the response reveals nothing.
  return { status: 200 };
}
