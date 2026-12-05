import pino from "pino";

/** Keys whose values are censored at any object depth (up to 4 levels). */
export const REDACTED_KEYS = [
  "phone",
  "phoneNumber",
  "phoneE164",
  "email",
  "authorization",
  "cookie",
  "token",
  "accessToken",
  "refreshToken",
  "secret",
  "password",
  "apiKey",
  "stripeSecretKey",
  // T1500: a restaurant's street address and pin are private like the phone.
  "addressLine",
  "addressLine2",
  "zipCode",
  "latitude",
  "longitude",
] as const;

export const REDACTION_CENSOR = "[Redacted]";

const MAX_REDACT_DEPTH = 4;

/** Builds explicit pino redact paths: `key`, `*.key`, `*.*.key`, `*.*.*.key`. */
export function buildRedactPaths(keys: readonly string[] = REDACTED_KEYS): string[] {
  const paths: string[] = [];
  for (const key of keys) {
    for (let depth = 0; depth < MAX_REDACT_DEPTH; depth++) {
      paths.push([...Array(depth).fill("*"), key].join("."));
    }
  }
  paths.push("req.headers.authorization", "req.headers.cookie");
  return paths;
}

export interface CreateLoggerOptions {
  service: string;
  level?: string;
  destination?: pino.DestinationStream;
}

export function createLogger({
  service,
  level = "info",
  destination,
}: CreateLoggerOptions): pino.Logger {
  const options: pino.LoggerOptions = {
    level,
    base: { service },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: buildRedactPaths(),
      censor: REDACTION_CENSOR,
    },
  };
  return destination ? pino(options, destination) : pino(options);
}
