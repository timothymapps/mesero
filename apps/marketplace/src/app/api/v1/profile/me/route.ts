// Worker's own profile (T602). The acting user is always the token subject; no user id is taken from the path or body.
import { PutProfileBody, WorkerProfileDto } from '@mesero/contracts';
import { getMyProfile, putMyProfile } from '../../../../../domain/profile/profile';
import { db } from '../../../../../lib/db';
import { readJson, respond, route } from '../../../../../lib/http';
import { imagePolicy } from '../../../../../lib/images';
import { parseInput } from '../../../../../server/errors';

export const dynamic = 'force-dynamic';

export const GET = route(['profile:read'], async ({ actor }) => {
  const body = await getMyProfile(db(), actor.userId, imagePolicy());
  return respond(WorkerProfileDto, { status: 200, body });
});

export const PUT = route(['profile:write'], async ({ req, actor }) => {
  const input = parseInput(PutProfileBody, await readJson(req));
  const body = await putMyProfile(db(), actor.userId, input, imagePolicy());
  return respond(WorkerProfileDto, { status: 200, body });
});
