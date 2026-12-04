// Pago automático (T1105). GET /auto-pay?restaurantId: the setting (payments:read). PUT /auto-pay?restaurantId:
// replace the setting (payments:autopay, held by OWNER only). The token's tenant must be that restaurant.
import { AutoPaySettingDto, ChargesQuery } from '@mesero/contracts';
import { getAutoPay, putAutoPay } from '../../../../domain/payments/auto-pay';
import { db } from '../../../../lib/db';
import { queryOf, readJson, respond, route } from '../../../../lib/http';
import { parseInput } from '../../../../server/errors';

export const dynamic = 'force-dynamic';

export const GET = route(['payments:read'], async ({ req, actor, auth }) => {
  const { restaurantId } = parseInput(ChargesQuery, queryOf(req));
  return respond(AutoPaySettingDto, {
    status: 200,
    body: await getAutoPay(db(), { ...actor, scopes: auth.scopes }, restaurantId),
  });
});

export const PUT = route(['payments:autopay'], async ({ req, actor, auth }) => {
  const { restaurantId } = parseInput(ChargesQuery, queryOf(req));
  const body = await readJson(req);
  return respond(AutoPaySettingDto, {
    status: 200,
    body: await putAutoPay(db(), { ...actor, scopes: auth.scopes }, restaurantId, body),
  });
});
