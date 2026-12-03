import {
  SignJWT,
  decodeJwt,
  decodeProtectedHeader,
  errors as joseErrors,
  importPKCS8,
  importSPKI,
  jwtVerify,
  type CryptoKey,
} from 'jose';

export const SERVICE_TOKEN_ALG = 'ES256';
export const SERVICE_TOKEN_TYP = 'service+jwt';
export const DEFAULT_TTL_SECONDS = 90;
export const MAX_TTL_SECONDS = 120;
const CLOCK_TOLERANCE_SECONDS = 5;

export type ServiceAuthErrorCode =
  | 'MISSING_TOKEN'
  | 'MALFORMED_TOKEN'
  | 'BAD_ALGORITHM'
  | 'UNKNOWN_ISSUER'
  | 'BAD_SIGNATURE'
  | 'WRONG_AUDIENCE'
  | 'EXPIRED'
  | 'TTL_TOO_LONG'
  | 'MISSING_SCOPE'
  | 'INVALID_CLAIMS';

/** Thrown for every verification failure. `status` is the HTTP status a route should return. */
export class ServiceAuthError extends Error {
  readonly code: ServiceAuthErrorCode;
  readonly status: 401 | 403;

  constructor(code: ServiceAuthErrorCode, message: string) {
    super(message);
    this.name = 'ServiceAuthError';
    this.code = code;
    this.status = code === 'MISSING_SCOPE' ? 403 : 401;
  }
}

export interface SignServiceTokenInput {
  /** PKCS#8 PEM of the calling service's ES256 private key. */
  privateKeyPem: string;
  /** Calling service name, e.g. "web". */
  iss: string;
  /** Target service name, e.g. "workforce". */
  aud: string;
  /** Acting user id. */
  sub: string;
  /** Restaurant id when the call is scoped to one restaurant. */
  tenant?: string;
  scope: readonly string[];
  /** Default 90 s, hard maximum 120 s. */
  ttlSeconds?: number;
}

export interface VerifiedServiceToken {
  callerService: string;
  userId: string;
  tenantId: string | null;
  scopes: string[];
  tokenId: string;
  expiresAt: Date;
}

export interface VerifyServiceTokenOptions {
  /** This service's name; the token's `aud` must equal it. */
  audience: string;
  /** Map of issuer service name → SPKI PEM public key. Only these issuers are accepted. */
  trustedKeys: Readonly<Record<string, string>>;
  /** Every one of these must be present in the token's `scope`. */
  requiredScopes?: readonly string[];
  /** Injectable clock for tests. */
  currentDate?: Date;
}

const privateKeyCache = new Map<string, Promise<CryptoKey>>();
const publicKeyCache = new Map<string, Promise<CryptoKey>>();

function importPrivate(pem: string): Promise<CryptoKey> {
  let key = privateKeyCache.get(pem);
  if (!key) {
    key = importPKCS8(pem, SERVICE_TOKEN_ALG);
    privateKeyCache.set(pem, key);
  }
  return key;
}

function importPublic(pem: string): Promise<CryptoKey> {
  let key = publicKeyCache.get(pem);
  if (!key) {
    key = importSPKI(pem, SERVICE_TOKEN_ALG);
    publicKeyCache.set(pem, key);
  }
  return key;
}

const NAME = /^[a-z][a-z0-9-]{1,40}$/;

export async function signServiceToken(input: SignServiceTokenInput): Promise<string> {
  const ttl = input.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > MAX_TTL_SECONDS) {
    throw new RangeError(`ttlSeconds must be an integer between 1 and ${MAX_TTL_SECONDS}`);
  }
  if (!NAME.test(input.iss) || !NAME.test(input.aud)) {
    throw new TypeError('iss and aud must be service names');
  }
  if (!input.sub) throw new TypeError('sub (acting user id) is required');
  if (input.scope.length === 0) throw new TypeError('at least one scope is required');

  const claims: Record<string, unknown> = { scope: [...input.scope] };
  if (input.tenant) claims.tenant = input.tenant;

  return new SignJWT(claims)
    .setProtectedHeader({ alg: SERVICE_TOKEN_ALG, typ: SERVICE_TOKEN_TYP, kid: input.iss })
    .setIssuer(input.iss)
    .setAudience(input.aud)
    .setSubject(input.sub)
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime(`${ttl}s`)
    .sign(await importPrivate(input.privateKeyPem));
}

export async function verifyServiceToken(
  token: string | null | undefined,
  options: VerifyServiceTokenOptions,
): Promise<VerifiedServiceToken> {
  if (!token) throw new ServiceAuthError('MISSING_TOKEN', 'missing service token');

  let header: ReturnType<typeof decodeProtectedHeader>;
  let unverified: ReturnType<typeof decodeJwt>;
  try {
    header = decodeProtectedHeader(token);
    unverified = decodeJwt(token);
  } catch {
    throw new ServiceAuthError('MALFORMED_TOKEN', 'malformed service token');
  }

  // Reject anything but ES256 before touching keys (blocks "none" and HS256 key-confusion).
  if (header.alg !== SERVICE_TOKEN_ALG) {
    throw new ServiceAuthError('BAD_ALGORITHM', 'unsupported token algorithm');
  }

  const issuer = typeof unverified.iss === 'string' ? unverified.iss : '';
  const pem = Object.prototype.hasOwnProperty.call(options.trustedKeys, issuer)
    ? options.trustedKeys[issuer]
    : undefined;
  if (!pem) throw new ServiceAuthError('UNKNOWN_ISSUER', 'untrusted token issuer');

  let payload: Awaited<ReturnType<typeof jwtVerify>>['payload'];
  try {
    const result = await jwtVerify(token, await importPublic(pem), {
      algorithms: [SERVICE_TOKEN_ALG],
      issuer,
      audience: options.audience,
      typ: SERVICE_TOKEN_TYP,
      requiredClaims: ['iss', 'aud', 'sub', 'exp', 'iat', 'jti'],
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
      ...(options.currentDate ? { currentDate: options.currentDate } : {}),
    });
    payload = result.payload;
  } catch (e) {
    if (e instanceof joseErrors.JWTExpired) throw new ServiceAuthError('EXPIRED', 'service token expired');
    if (e instanceof joseErrors.JWSSignatureVerificationFailed)
      throw new ServiceAuthError('BAD_SIGNATURE', 'bad token signature');
    if (e instanceof joseErrors.JWTClaimValidationFailed && e.claim === 'aud')
      throw new ServiceAuthError('WRONG_AUDIENCE', 'token not issued for this service');
    throw new ServiceAuthError('INVALID_CLAIMS', 'invalid service token');
  }

  const { exp, iat, sub, jti } = payload;
  if (typeof exp !== 'number' || typeof iat !== 'number' || exp - iat > MAX_TTL_SECONDS) {
    throw new ServiceAuthError('TTL_TOO_LONG', 'service token lifetime too long');
  }
  // Tokens "issued in the future" beyond tolerance are rejected too.
  const now = Math.floor((options.currentDate ?? new Date()).getTime() / 1000);
  if (iat > now + CLOCK_TOLERANCE_SECONDS) {
    throw new ServiceAuthError('INVALID_CLAIMS', 'token issued in the future');
  }

  const scope = payload.scope;
  if (!Array.isArray(scope) || !scope.every((s): s is string => typeof s === 'string')) {
    throw new ServiceAuthError('INVALID_CLAIMS', 'invalid scope claim');
  }
  const tenant = payload.tenant;
  if (tenant !== undefined && typeof tenant !== 'string') {
    throw new ServiceAuthError('INVALID_CLAIMS', 'invalid tenant claim');
  }

  const missing = (options.requiredScopes ?? []).filter((s) => !scope.includes(s));
  if (missing.length > 0) {
    throw new ServiceAuthError('MISSING_SCOPE', `missing scope: ${missing.join(' ')}`);
  }

  return {
    callerService: issuer,
    userId: sub as string,
    tenantId: tenant ?? null,
    scopes: scope,
    tokenId: jti as string,
    expiresAt: new Date(exp * 1000),
  };
}

/** Parses SERVICE_PUBLIC_KEYS (JSON object issuer → PEM). Throws without echoing the value. */
export function parseTrustedKeys(json: string | undefined): Record<string, string> {
  if (!json) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new TypeError('SERVICE_PUBLIC_KEYS is not valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError('SERVICE_PUBLIC_KEYS must be a JSON object');
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (typeof v !== 'string' || !v.includes('BEGIN PUBLIC KEY')) {
      throw new TypeError(`SERVICE_PUBLIC_KEYS entry "${k}" is not a PEM public key`);
    }
    out[k] = v;
  }
  return out;
}
