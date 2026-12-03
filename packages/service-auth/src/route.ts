import { ServiceAuthError, verifyServiceToken, type VerifiedServiceToken } from './token';

export type ServiceAuthContext = VerifiedServiceToken;

export interface WithServiceAuthOptions {
  /** This service's name (token `aud`). */
  audience: string;
  /** Returns issuer → SPKI PEM. Called per request so key rotation needs no redeploy logic here. */
  trustedKeys: () => Readonly<Record<string, string>>;
  scopes: readonly string[];
}

type RouteHandler<P> = (req: Request, ctx: P) => Response | Promise<Response>;
type AuthedHandler<P> = (
  req: Request,
  ctx: P,
  auth: ServiceAuthContext,
) => Response | Promise<Response>;

/** RFC 7807-style error body (shape from docs/plan/api.md). */
export function problem(status: number, code: string, title: string): Response {
  return new Response(JSON.stringify({ type: 'about:blank', title, status, code }), {
    status,
    headers: { 'content-type': 'application/problem+json' },
  });
}

export function bearerToken(req: Request): string | null {
  const value = req.headers.get('authorization');
  if (!value) return null;
  const match = /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/.exec(value.trim());
  return match?.[1] ?? null;
}

/**
 * Wraps a Next.js route handler: verifies the service token and passes the verified identity.
 * Tenant enforcement is done by the handler with `assertTenant` because the restaurant id may
 * come from the path, query or body.
 */
export function withServiceAuth<P = unknown>(
  handler: AuthedHandler<P>,
  options: WithServiceAuthOptions,
): RouteHandler<P> {
  return async (req, ctx) => {
    let verified: VerifiedServiceToken;
    try {
      verified = await verifyServiceToken(bearerToken(req), {
        audience: options.audience,
        trustedKeys: options.trustedKeys(),
        requiredScopes: options.scopes,
      });
    } catch (e) {
      if (e instanceof ServiceAuthError) {
        return e.status === 403
          ? problem(403, 'FORBIDDEN', 'Forbidden')
          : problem(401, 'UNAUTHENTICATED', 'Unauthenticated');
      }
      throw e;
    }
    return handler(req, ctx, verified);
  };
}

/** Throws a 403-mapped error unless the token is scoped to `restaurantId`. */
export function assertTenant(auth: VerifiedServiceToken, restaurantId: string): void {
  if (!auth.tenantId || auth.tenantId !== restaurantId) {
    throw new TenantMismatchError();
  }
}

export class TenantMismatchError extends Error {
  readonly status = 403;
  readonly code = 'FORBIDDEN_TENANT';
  constructor() {
    super('token tenant does not match the requested restaurant');
    this.name = 'TenantMismatchError';
  }
}
