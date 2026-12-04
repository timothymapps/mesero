// The worker's payout account status (T802). 404 NOT_FOUND until onboarding was started.
import { AccountStatusDto } from '@mesero/contracts';
import { accountStatus } from '../../../../../domain/accounts/accounts';
import { db } from '../../../../../lib/db';
import { respond, route } from '../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const GET = route(['payments:read'], async ({ actor }) =>
  respond(AccountStatusDto, { status: 200, body: await accountStatus(db(), actor.userId) }),
);
