// Public gig board client (T608). Calls Marketplace's public gig endpoints with no user identity. Web renders the
// board server-side, so Marketplace sees web's address; to keep its per-IP limit per visitor, web sends the
// visitor's IP in x-mesero-client-ip with a short-lived `web` token (scope gigs:proxy, sub = public) vouching for
// it. Every response is validated.
import 'server-only';
import { PostingDto, type GigsQuery } from '@mesero/contracts';
import { signServiceToken } from '@mesero/service-auth';
import { env } from '../../lib/env';

export type GigErrorCode = 'NOT_FOUND' | 'VALIDATION' | 'RATE_LIMITED' | 'UNAVAILABLE';
export type GigResult<T> = { ok: true; data: T } | { ok: false; code: GigErrorCode };

export interface GigClientOptions {
  /** Marketplace base URL. Defaults to MARKETPLACE_URL from the environment. */
  baseUrl?: string;
  fetch?: typeof fetch;
  /** The visitor's IP (see visitorIpOf). Sent only together with a proxy token. */
  clientIp?: string;
  /** Signs the gigs:proxy token. Defaults to SERVICE_JWT_PRIVATE_KEY; returns undefined when no key is set. */
  proxyToken?: () => Promise<string | undefined>;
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
  if (query.cuisineType !== undefined) params.set('cuisineType', query.cuisineType);
  return params.toString();
}

function codeForStatus(status: number): GigErrorCode {
  if (status === 404) return 'NOT_FOUND';
  if (status === 400 || status === 422) return 'VALIDATION';
  if (status === 429) return 'RATE_LIMITED';
  return 'UNAVAILABLE';
}

/** The visitor's IP from the incoming request headers (Vercel sets x-real-ip and x-forwarded-for). */
export function visitorIpOf(h: { get(name: string): string | null }): string | undefined {
  const real = h.get('x-real-ip')?.trim();
  if (real) return real;
  return h.get('x-forwarded-for')?.split(',')[0]?.trim() || undefined;
}

async function defaultProxyToken(): Promise<string | undefined> {
  let key: string | undefined;
  try {
    key = env().SERVICE_JWT_PRIVATE_KEY;
  } catch {
    return undefined;
  }
  if (!key) return undefined;
  return signServiceToken({ privateKeyPem: key, iss: 'web', aud: 'marketplace', sub: 'public', scope: ['gigs:proxy'], ttlSeconds: 60 });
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
  if (opts.clientIp) {
    const token = await (opts.proxyToken ?? defaultProxyToken)().catch(() => undefined);
    if (token) {
      headers.authorization = `Bearer ${token}`;
      headers['x-mesero-client-ip'] = opts.clientIp;
    }
  }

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
