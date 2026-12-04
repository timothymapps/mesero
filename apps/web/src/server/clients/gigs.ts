// Public gig board client (T608). Calls Marketplace's unauthenticated gig endpoints: no token is ever sent, the
// visitor's IP is forwarded so Marketplace's per-IP limit applies per visitor, and every response is validated.
import 'server-only';
import { PostingDto, type GigsQuery } from '@mesero/contracts';
import { env } from '../../lib/env';

export type GigErrorCode = 'NOT_FOUND' | 'VALIDATION' | 'RATE_LIMITED' | 'UNAVAILABLE';
export type GigResult<T> = { ok: true; data: T } | { ok: false; code: GigErrorCode };

export interface GigClientOptions {
  /** Marketplace base URL. Defaults to MARKETPLACE_URL from the environment. */
  baseUrl?: string;
  fetch?: typeof fetch;
  /** The visitor's x-forwarded-for value, forwarded as-is. */
  forwardedFor?: string;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 5_000;
const REVALIDATE_SECONDS = 30;

/** Builds the list query string from the filters that are set. Unset filters are left out entirely. */
export function gigsQueryString(query: GigsQuery): string {
  const params = new URLSearchParams();
  if (query.townCode !== undefined) params.set('townCode', query.townCode);
  if (query.positionCode !== undefined) params.set('positionCode', query.positionCode);
  if (query.from !== undefined) params.set('from', query.from);
  if (query.to !== undefined) params.set('to', query.to);
  if (query.minRateCents !== undefined) params.set('minRateCents', String(query.minRateCents));
  return params.toString();
}

function codeForStatus(status: number): GigErrorCode {
  if (status === 404) return 'NOT_FOUND';
  if (status === 400 || status === 422) return 'VALIDATION';
  if (status === 429) return 'RATE_LIMITED';
  return 'UNAVAILABLE';
}

function baseUrlOf(opts: GigClientOptions): string | undefined {
  if (opts.baseUrl !== undefined) return opts.baseUrl;
  try {
    return env().MARKETPLACE_URL;
  } catch {
    return undefined;
  }
}

/** One unauthenticated GET against the gig API. `parse` validates a 2xx body against its contract. */
async function getPublic<T>(
  path: string,
  parse: (body: unknown) => T,
  opts: GigClientOptions,
): Promise<GigResult<T>> {
  const base = baseUrlOf(opts);
  if (!base) return { ok: false, code: 'UNAVAILABLE' };

  const headers: Record<string, string> = { accept: 'application/json' };
  if (opts.forwardedFor) headers['x-forwarded-for'] = opts.forwardedFor;

  let res: Response;
  try {
    res = await (opts.fetch ?? fetch)(`${base.replace(/\/+$/, '')}${path}`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      next: { revalidate: REVALIDATE_SECONDS },
    });
  } catch {
    return { ok: false, code: 'UNAVAILABLE' };
  }

  if (!res.ok) return { ok: false, code: codeForStatus(res.status) };

  try {
    return { ok: true, data: parse(await res.json()) };
  } catch {
    return { ok: false, code: 'UNAVAILABLE' };
  }
}

/** The public board: open, future gigs of listed restaurants, filtered by the set fields of `query`. */
export function listGigs(query: GigsQuery, opts: GigClientOptions = {}): Promise<GigResult<PostingDto[]>> {
  const qs = gigsQueryString(query);
  return getPublic(`/api/v1/gigs${qs ? `?${qs}` : ''}`, (body) => PostingDto.array().parse(body), opts);
}

/** One public gig. NOT_FOUND when the gig is not public, or the board is off. */
export function getGig(id: string, opts: GigClientOptions = {}): Promise<GigResult<PostingDto>> {
  return getPublic(`/api/v1/gigs/${encodeURIComponent(id)}`, (body) => PostingDto.parse(body), opts);
}
