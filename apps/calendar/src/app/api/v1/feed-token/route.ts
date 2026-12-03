import { FeedTokenDto } from '@mesero/contracts';
import { route, respond } from '../../../../lib/http';
import { feedDeps } from '../../../../server/feed/deps';
import { issueFeedToken, revokeFeedToken } from '../../../../server/feed/service';

export const dynamic = 'force-dynamic';

/** Issues (or regenerates) the caller's ICS feed URL. The raw token is returned here only. */
export const POST = route(['availability:write'], async ({ actor }) => {
  const result = await issueFeedToken(feedDeps(), actor.userId);
  return respond(FeedTokenDto, { status: 201, body: result });
});

/** Revokes the caller's feed URL. */
export const DELETE = route(['availability:write'], async ({ actor }) => {
  await revokeFeedToken(feedDeps(), actor.userId);
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
});
