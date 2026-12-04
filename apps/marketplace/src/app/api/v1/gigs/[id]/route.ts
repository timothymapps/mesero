// One public gig (T607). Same rules as the board: open, future, listed restaurant; 404 otherwise.
import { PostingDto, parseOut } from '@mesero/contracts';
import { getGig } from '../../../../../domain/postings/postings';
import { db } from '../../../../../lib/db';
import { publicGigs } from '../public';

export const dynamic = 'force-dynamic';

export function GET(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return publicGigs(req, async () => {
    const { id } = await ctx.params;
    return Response.json(parseOut(PostingDto, await getGig(db(), id, new Date())));
  });
}
