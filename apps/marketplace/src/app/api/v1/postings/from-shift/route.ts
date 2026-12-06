// POST /api/v1/postings/from-shift (T1505, "Publicar como gig"): posts an open schedule shift as it is. The token's
// tenant must be the restaurant (postings:write, OWNER/MANAGER only); Workforce refuses another restaurant's shift.
// No Idempotency-Key needed: a repeat finds the shift's live posting and returns it (200).
import { PostingDto } from '@mesero/contracts';
import { createPostingFromShift } from '../../../../../domain/postings/postings';
import { postingDeps } from '../../../../../lib/deps';
import { readJson, respond, route } from '../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route(['postings:write'], async ({ req, actor }) => {
  const input = await readJson(req);
  const result = await createPostingFromShift(postingDeps(), actor, input);
  return respond(PostingDto, result);
});
