// Owner postings (T607): list the restaurant's own postings; create one (open GIG shift in Workforce + posting).
// Both need the token's tenant to be the restaurant; Core gives postings:* to OWNER/MANAGER only.
import { PostingDto, PostingStatus } from '@mesero/contracts';
import { createPosting, listPostings } from '../../../../domain/postings/postings';
import { postingDeps } from '../../../../lib/deps';
import { db } from '../../../../lib/db';
import { idempotencyKey, queryOf, readJson, respond, route } from '../../../../lib/http';
import { MarketplaceError, parseInput } from '../../../../server/errors';

export const dynamic = 'force-dynamic';

const PostingList = PostingDto.array();

export const GET = route(['postings:read'], async ({ req, actor }) => {
  const q = queryOf(req);
  if (!q.restaurantId) throw new MarketplaceError('VALIDATION', 'restaurantId is required', { restaurantId: 'required' });
  const status = q.status === undefined ? undefined : parseInput(PostingStatus, q.status);
  const body = await listPostings(db(), actor, { restaurantId: q.restaurantId, ...(status ? { status } : {}) });
  return respond(PostingList, { status: 200, body });
});

export const POST = route(['postings:write'], async ({ req, actor }) => {
  const key = idempotencyKey(req);
  const input = await readJson(req);
  const result = await createPosting(postingDeps(), actor, input, key);
  return respond(PostingDto, result);
});
