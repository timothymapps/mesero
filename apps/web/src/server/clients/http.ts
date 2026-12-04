// Shared transport for Core → service REST calls (T500). Pure (no Next imports) so it is testable with a fake
// fetch. Every call mints its own short-lived ES256 service token (iss web, aud <service>, sub = acting user,
// tenant = restaurant when the call is restaurant-scoped, the scopes the caller's role allows), times out after
// 5 s, forwards x-request-id, validates the response against its contract and maps problem+json to
// ServiceError. Only GETs are retried (once, on a network error, timeout or 502/503/504).
import { Problem, type ErrorCode } from '@mesero/contracts';
import { REQUEST_ID_HEADER } from '@mesero/observability';
import { signServiceToken } from '@mesero/service-auth';

export type ServiceName = 'workforce' | 'calendar' | 'marketplace' | 'payments' | 'notifications';

export const DEFAULT_TIMEOUT_MS = 5_000;

/** Who is calling and for which restaurant. Built by `actor.ts` from a membership read on this request. */
export interface CallContext {
  userId: string;
  tenantId?: string;
  scopes: readonly string[];
  requestId?: string;
}

export interface ServiceConfig {
  service: ServiceName;
  /** Base URL of the service (e.g. WORKFORCE_URL). Unset → every call fails with ServiceUnavailableError. */
  baseUrl: string | undefined;
  /** Core's PKCS#8 private key (SERVICE_JWT_PRIVATE_KEY). */
  privateKeyPem: string | undefined;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** A service answered with a problem response. `code` is the contract's ErrorCode. */
export class ServiceError extends Error {
  constructor(
    readonly service: ServiceName,
    readonly status: number,
    readonly code: ErrorCode,
    readonly detail?: string,
    readonly fields?: Record<string, string>,
  ) {
    super(`${service} ${status} ${code}`);
    this.name = 'ServiceError';
  }
}

/** The service could not be reached, timed out, is not configured, or answered something unusable. */
export class ServiceUnavailableError extends Error {
  constructor(
    readonly service: ServiceName,
    reason: string,
  ) {
    super(`${service} unavailable: ${reason}`);
    this.name = 'ServiceUnavailableError';
  }
}

/** Anything with a zod-like `parse`; structural so the contracts' zod instance is used as is. */
export interface Schema<T> {
  parse(input: unknown): T;
}

export interface Call<T> {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  json?: unknown;
  form?: FormData;
  idempotencyKey?: string;
  /** Response schema; omit for 204 endpoints. */
  schema?: Schema<T>;
}

const RETRYABLE = new Set([502, 503, 504]);

function urlFor(cfg: ServiceConfig, call: Call<unknown>): string {
  if (!cfg.baseUrl) throw new ServiceUnavailableError(cfg.service, 'not configured');
  const url = new URL(`${cfg.baseUrl.replace(/\/+$/, '')}/api/v1${call.path}`);
  for (const [k, v] of Object.entries(call.query ?? {})) {
    if (v !== undefined) url.searchParams.set(k, String(v));
  }
  return url.toString();
}

async function problemOf(cfg: ServiceConfig, res: Response): Promise<ServiceError | ServiceUnavailableError> {
  const body: unknown = await res.json().catch(() => null);
  const parsed = Problem.safeParse(body);
  if (parsed.success) {
    const p = parsed.data;
    return new ServiceError(cfg.service, res.status, p.code, p.detail, p.fields);
  }
  return RETRYABLE.has(res.status) || res.status >= 500
    ? new ServiceUnavailableError(cfg.service, `status ${res.status}`)
    : new ServiceError(cfg.service, res.status, 'INTERNAL');
}

/** Performs one service call. Returns the parsed body, or undefined for 204 / no schema. */
export async function callService<T>(cfg: ServiceConfig, ctx: CallContext, call: Call<T>): Promise<T> {
  if (!cfg.privateKeyPem) throw new ServiceUnavailableError(cfg.service, 'not configured');
  const url = urlFor(cfg, call);
  const doFetch = cfg.fetch ?? fetch;
  const attempts = call.method === 'GET' ? 2 : 1;

  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const token = await signServiceToken({
      privateKeyPem: cfg.privateKeyPem,
      iss: 'web',
      aud: cfg.service,
      sub: ctx.userId,
      ...(ctx.tenantId ? { tenant: ctx.tenantId } : {}),
      scope: ctx.scopes,
      ttlSeconds: 60,
    });
    const headers: Record<string, string> = { authorization: `Bearer ${token}`, accept: 'application/json' };
    if (ctx.requestId) headers[REQUEST_ID_HEADER] = ctx.requestId;
    if (call.idempotencyKey) headers['idempotency-key'] = call.idempotencyKey;
    let body: BodyInit | undefined;
    if (call.form) body = call.form;
    else if (call.json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(call.json);
    }

    let res: Response;
    try {
      res = await doFetch(url, {
        method: call.method,
        headers,
        ...(body !== undefined ? { body } : {}),
        signal: AbortSignal.timeout(cfg.timeoutMs ?? DEFAULT_TIMEOUT_MS),
        cache: 'no-store',
      });
    } catch (e) {
      lastError = new ServiceUnavailableError(cfg.service, e instanceof Error ? e.name : 'network error');
      continue;
    }

    if (res.ok) {
      if (res.status === 204 || !call.schema) return undefined as T;
      try {
        return call.schema.parse(await res.json());
      } catch {
        // A response that breaks its contract is never passed on.
        throw new ServiceUnavailableError(cfg.service, 'response failed its contract');
      }
    }
    const err = await problemOf(cfg, res);
    if (RETRYABLE.has(res.status) && attempt < attempts) {
      lastError = err;
      continue;
    }
    throw err;
  }
  throw lastError ?? new ServiceUnavailableError(cfg.service, 'unreachable');
}
