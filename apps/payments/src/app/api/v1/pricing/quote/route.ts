// GET /pricing/quote?hourlyRateCents&minutes (T804): a pure function of config (pay, fee, total, feeEnabled).
import { QuoteDto, QuoteQuery } from '@mesero/contracts';
import { quote } from '@mesero/pricing';
import { env } from '../../../../../lib/env';
import { respond, route } from '../../../../../lib/http';
import { parseInput } from '../../../../../server/errors';

export const dynamic = 'force-dynamic';

export const GET = route(['payments:read'], async ({ req }) => {
  const sp = new URL(req.url).searchParams;
  const q = parseInput(QuoteQuery, { hourlyRateCents: sp.get('hourlyRateCents') ?? undefined, minutes: sp.get('minutes') ?? undefined });
  const cfg = env();
  const fee = { enabled: cfg.PLATFORM_FEE_ENABLED, bps: cfg.PLATFORM_FEE_BPS, minCents: cfg.PLATFORM_FEE_MIN_CENTS, maxCents: cfg.PLATFORM_FEE_MAX_CENTS };
  return respond(QuoteDto, { status: 200, body: quote({ hourlyRateCents: q.hourlyRateCents, minutes: q.minutes, fee }) });
});
