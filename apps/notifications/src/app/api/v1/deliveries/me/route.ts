// The caller's in-app notifications list (T1822). Scope notify:send, user-level: the token's subject is the user and
// no tenant is needed (a person's notifications span every restaurant). Only the caller's own rows; never a phone.
import { NotificationInboxDto } from '@mesero/contracts';
import { listInbox } from '../../../../../domain/inbox';
import { db } from '../../../../../lib/db';
import { queryOf, respond, route } from '../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const GET = route(['notify:send'], async ({ req, actor }) =>
  respond(NotificationInboxDto, { status: 200, body: await listInbox(db(), actor.userId, queryOf(req)) }),
);
