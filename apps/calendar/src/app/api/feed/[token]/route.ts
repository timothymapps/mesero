import { feedDeps } from '../../../../server/feed/deps';
import { feedForToken } from '../../../../server/feed/service';
import { FEED_TOKEN_PATTERN } from '../../../../server/feed/token';

export const dynamic = 'force-dynamic';

/** One body for every failure, so a response never hints whether a token ever existed. */
function notFound(): Response {
  return new Response('Not found', {
    status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
  });
}

/**
 * Public ICS feed (no service auth). The token in the path is the only credential; it is looked up by its HMAC.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await ctx.params;
  if (!FEED_TOKEN_PATTERN.test(token)) return notFound();

  const body = await feedForToken(feedDeps(), token);
  if (body === null) return notFound();

  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'cache-control': 'private, max-age=300',
      'x-robots-tag': 'noindex',
      'content-disposition': 'inline; filename="turnos.ics"',
    },
  });
}
