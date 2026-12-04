// The caller's notification preferences (T700). Scope notify:send, user-level: the token's subject is the user.
// Never returns anything about the phone number (only whether SMS is opted out).
import { NotificationPreferencesDto } from '@mesero/contracts';
import { getPreferences, putPreferences } from '../../../../../domain/preferences';
import { db } from '../../../../../lib/db';
import { readJson, respond, route } from '../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const GET = route(['notify:send'], async ({ actor }) =>
  respond(NotificationPreferencesDto, { status: 200, body: await getPreferences(db(), actor.userId) }),
);

export const PUT = route(['notify:send'], async ({ req, actor }) =>
  respond(NotificationPreferencesDto, { status: 200, body: await putPreferences(db(), actor.userId, await readJson(req)) }),
);
