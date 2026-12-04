// One owner posting (T607): PATCH rate/note while OPEN; DELETE cancels (Workforce shift first) while OPEN and unmatched.
import { PostingDto } from '@mesero/contracts';
import { cancelPosting, patchPosting } from '../../../../../domain/postings/postings';
import { postingDeps } from '../../../../../lib/deps';
import { readJson, respond, route } from '../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const PATCH = route<{ id: string }>(['postings:write'], async ({ req, params, actor }) => {
  const body = await patchPosting(postingDeps(), actor, params.id, await readJson(req));
  return respond(PostingDto, { status: 200, body });
});

export const DELETE = route<{ id: string }>(['postings:write'], async ({ params, actor }) => {
  const body = await cancelPosting(postingDeps(), actor, params.id);
  return respond(PostingDto, { status: 200, body });
});
