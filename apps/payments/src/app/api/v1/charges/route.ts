// GET /charges?restaurantId (T804): the restaurant's payments, with feeEnabled so the UI shows a fee line only when
// PLATFORM_FEE_ENABLED. The token's tenant must be that restaurant.
import { ChargesDto } from '@mesero/contracts';
import { charges } from '../../../../domain/payments/reads';
import { db } from '../../../../lib/db';
import { env } from '../../../../lib/env';
import { respond, route } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

export const GET = route(['payments:read'], async ({ req, actor, auth }) => {
  const query = { restaurantId: new URL(req.url).searchParams.get('restaurantId') ?? undefined };
  return respond(ChargesDto, { status: 200, body: await charges(db(), { ...actor, scopes: auth.scopes }, query, env().PLATFORM_FEE_ENABLED) });
});
