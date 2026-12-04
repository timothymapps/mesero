// Twilio inbound SMS webhook (T702). Signature checked in the domain; always answers with empty TwiML.
// Not a service-token route: Twilio signs with X-Twilio-Signature, and the console provider has no webhook (404).
import { handleSmsInbound } from '../../../../../domain/sms-inbound';
import { db } from '../../../../../lib/db';
import { env } from '../../../../../lib/env';

export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<Response> {
  const cfg = env();
  const outcome = await handleSmsInbound(
    { prisma: db(), provider: cfg.SMS_PROVIDER, authToken: cfg.TWILIO_AUTH_TOKEN, appUrl: cfg.APP_URL },
    { signature: req.headers.get('x-twilio-signature'), body: await req.text() },
  );
  if (outcome.status !== 200) return new Response(null, { status: outcome.status });
  return new Response('<Response/>', { status: 200, headers: { 'content-type': 'text/xml', 'cache-control': 'no-store' } });
}
