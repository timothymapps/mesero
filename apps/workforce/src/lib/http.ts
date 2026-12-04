// HTTP layer for /api/v1 (T302). Every route goes through `route()`:
//   service token (withServiceAuth: signature, audience, expiry, scopes)
//   → the token MUST carry a tenant (every Workforce route is restaurant-scoped)
//   → handler (Zod parse → domain call) → `respond()` (parseOut against the response contract)
//   → any thrown error becomes an RFC 7807-style problem+json. Unknown errors are 500 with no detail.
// Handlers must still compare the tenant with the restaurant they touch: `requireRestaurant()` for a
// restaurantId in the query/body; shift-id routes are tenant-checked by the domain (other tenants → 404).
import {
  ContractOutputError,
  IdempotencyKey,
  parseOut,
  type ErrorCode,
  type Problem,
} from '@mesero/contracts';
import {
  TenantMismatchError,
  assertTenant,
  withServiceAuth,
  type ServiceAuthContext,
} from '@mesero/service-auth';
import { parseInput, WorkforceError } from '../server/shifts/errors';
import type { Actor } from '../server/shifts/service';
import { env } from './env';

export const AUDIENCE = 'workforce';
/** Request bodies are small JSON documents; anything larger is refused before parsing. */
export const MAX_BODY_BYTES = 64 * 1024;

const TITLES: Partial<Record<ErrorCode, string>> = {
  VALIDATION: 'Invalid request',
  UNAUTHENTICATED: 'Unauthenticated',
  FORBIDDEN: 'Forbidden',
  FORBIDDEN_TENANT: 'Forbidden for this restaurant',
  NOT_FOUND: 'Not found',
  CONFLICT: 'Conflict',
  IDEMPOTENCY_CONFLICT: 'Idempotency-Key reused with a different request',
  SHIFT_OVERLAP: 'Shift overlaps another shift for this person',
  OCCUPIED: 'Person is not available',
  UNPROCESSABLE: 'Unprocessable request',
  POSITION_ARCHIVED: 'Position is archived',
  INTERNAL: 'Internal error',
  UNAVAILABLE: 'A required service is unavailable; nothing was changed',
};

export function problemResponse(
  status: number,
  code: ErrorCode,
  detail?: string,
  fields?: Record<string, string>,
): Response {
  const body: Problem = { type: 'about:blank', title: TITLES[code] ?? code, status, code };
  if (detail) body.detail = detail;
  if (fields && Object.keys(fields).length) body.fields = fields;
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/problem+json', 'cache-control': 'no-store' },
  });
}

/** Maps anything thrown by a handler to a problem response. Never echoes unknown error messages. */
export function toProblem(e: unknown): Response {
  if (e instanceof WorkforceError) {
    return problemResponse(e.status, e.code, e.message !== e.code ? e.message : undefined, e.fields);
  }
  if (e instanceof TenantMismatchError) return problemResponse(403, 'FORBIDDEN_TENANT');
  if (e instanceof ContractOutputError) {
    console.error('[workforce] response failed its contract', e.issues);
  } else {
    console.error('[workforce] unhandled error', e instanceof Error ? e.name : typeof e);
  }
  return problemResponse(500, 'INTERNAL');
}

export interface RouteContext<P> {
  params: Promise<P>;
}

export interface HandlerArgs<P> {
  req: Request;
  params: P;
  auth: ServiceAuthContext;
  /** Acting user + the token's restaurant, as the domain expects them. */
  actor: Actor & { tenantId: string };
}

/**
 * Wraps a Next.js route handler. `scopes` are all required. A token without a tenant gets 403
 * FORBIDDEN_TENANT: no Workforce route is user-level.
 */
export function route<P = Record<string, never>>(
  scopes: readonly string[],
  handler: (args: HandlerArgs<P>) => Promise<Response>,
): (req: Request, ctx: RouteContext<P>) => Promise<Response> {
  const authed = withServiceAuth<RouteContext<P>>(
    async (req, ctx, auth) => {
      try {
        if (!auth.tenantId) throw new TenantMismatchError();
        const params = ctx?.params ? await ctx.params : ({} as P);
        return await handler({ req, params, auth, actor: { userId: auth.userId, tenantId: auth.tenantId } });
      } catch (e) {
        return toProblem(e);
      }
    },
    { audience: AUDIENCE, trustedKeys: () => env().SERVICE_PUBLIC_KEYS, scopes },
  );
  return async (req, ctx) => {
    try {
      return await authed(req, ctx);
    } catch (e) {
      return toProblem(e); // e.g. configuration errors while loading trusted keys
    }
  };
}

/** 403 FORBIDDEN_TENANT unless the token's tenant is `restaurantId`. */
export function requireRestaurant(auth: ServiceAuthContext, restaurantId: string): void {
  assertTenant(auth, restaurantId);
}

/** Query string as a plain object (last value wins for repeated keys). */
export function queryOf(req: Request): Record<string, string> {
  return Object.fromEntries(new URL(req.url).searchParams);
}

/** JSON body; 400 VALIDATION when missing, too large or not JSON. */
export async function readJson(req: Request): Promise<unknown> {
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY_BYTES) throw new WorkforceError('VALIDATION', 'body too large');
  const text = await req.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    throw new WorkforceError('VALIDATION', 'body too large');
  }
  if (!text.trim()) throw new WorkforceError('VALIDATION', 'body required');
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new WorkforceError('VALIDATION', 'body must be JSON');
  }
}

/** The `Idempotency-Key` header (a UUID) or undefined; 400 VALIDATION when malformed. */
export function idempotencyKey(req: Request): string | undefined {
  const raw = req.headers.get('idempotency-key');
  if (raw === null) return undefined;
  return parseInput(IdempotencyKey, raw.trim());
}

/** Validates the body against its response contract (unknown keys stripped) and serialises it. */
export function respond(
  schema: Parameters<typeof parseOut>[0],
  result: { status: number; body: unknown; replayed?: boolean },
): Response {
  const body = parseOut(schema, result.body);
  const headers: Record<string, string> = { 'cache-control': 'no-store' };
  if (result.replayed) headers['idempotent-replayed'] = 'true';
  return Response.json(body, { status: result.status, headers });
}
