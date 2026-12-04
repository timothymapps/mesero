// The caller's browser push subscriptions (T701). Scope notify:send, user-level: the token's subject is the user.
import { subscribe, unsubscribe } from '../../../../domain/push-subscriptions';
import { db } from '../../../../lib/db';
import { readJson, route } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

const noContent = () => new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });

export const POST = route(['notify:send'], async ({ req, actor }) => {
  await subscribe(db(), actor.userId, await readJson(req));
  return noContent();
});

export const DELETE = route(['notify:send'], async ({ req, actor }) => {
  await unsubscribe(db(), actor.userId, await readJson(req));
  return noContent();
});
