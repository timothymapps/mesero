// Public gig board (T607, E29): open future postings of listed restaurants. No auth; rate-limited per IP.
import { PostingDto, parseOut } from '@mesero/contracts';
import { listGigs } from '../../../../domain/postings/postings';
import { db } from '../../../../lib/db';
import { queryOf } from '../../../../lib/http';
import { publicGigs } from './public';

export const dynamic = 'force-dynamic';

export function GET(req: Request): Promise<Response> {
  return publicGigs(req, async () => {
    const body = parseOut(PostingDto.array(), await listGigs(db(), queryOf(req), new Date()));
    return Response.json(body);
  });
}
