// GET /earnings?from&to (T804): the acting worker's payments. No tenant: the token subject is the worker.
import { EarningsDto } from '@mesero/contracts';
import { earnings } from '../../../../domain/payments/reads';
import { db } from '../../../../lib/db';
import { respond, route } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

export const GET = route(['payments:read'], async ({ req, actor, auth }) => {
  const sp = new URL(req.url).searchParams;
  const query = { from: sp.get('from') ?? undefined, to: sp.get('to') ?? undefined };
  return respond(EarningsDto, { status: 200, body: await earnings(db(), { ...actor, scopes: auth.scopes }, query) });
});
