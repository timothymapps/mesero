// Marks the caller's in-app notifications read up to a time (T1822). Scope notify:send, user-level. 204.
import { markInboxSeen } from '../../../../../../domain/inbox';
import { db } from '../../../../../../lib/db';
import { readJson, route } from '../../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route(['notify:send'], async ({ req, actor }) => {
  await markInboxSeen(db(), actor.userId, await readJson(req), new Date());
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
});
