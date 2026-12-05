import { z } from "zod";

export const SERVICES = [
  "web",
  "workforce",
  "calendar",
  "marketplace",
  "payments",
  "notifications",
] as const;

export type ServiceName = (typeof SERVICES)[number];

export type Source = Record<string, string | undefined>;

/**
 * Every variable this package knows about. Optional (`?`) means the value may
 * be absent at runtime: secrets are optional in the type because they may be
 * absent in NODE_ENV=test, and conditionally required variables are optional
 * because their requirement depends on a product switch.
 */
export interface EnvVars {
  NODE_ENV: "development" | "test" | "production";
  VERCEL_ENV?: "development" | "preview" | "production";
  APP_URL: string;
  SERVICE_NAME: ServiceName;
  SERVICE_JWT_PRIVATE_KEY?: string;
  SERVICE_PUBLIC_KEYS: Record<string, string>;
  WORKFORCE_URL?: string;
  CALENDAR_URL?: string;
  MARKETPLACE_URL?: string;
  PAYMENTS_URL?: string;
  NOTIFICATIONS_URL?: string;
  CORE_URL?: string;
  CRON_SECRET?: string;
  EVENT_BUS: "qstash" | "memory";
  QSTASH_TOKEN?: string;
  QSTASH_CURRENT_SIGNING_KEY?: string;
  QSTASH_NEXT_SIGNING_KEY?: string;
  /** QStash API base URL. Unset = https://qstash.upstash.io. Local dev points it at a relay (scripts/demo). */
  QSTASH_URL?: string;

  // Product switches
  PLATFORM_FEE_ENABLED: boolean;
  PLATFORM_FEE_BPS: number;
  PLATFORM_FEE_MIN_CENTS: number;
  PLATFORM_FEE_MAX_CENTS: number;
  SUBSCRIPTION_REQUIRED: boolean;
  MIN_HOURLY_RATE_CENTS: number;
  PAY_HOURS_ADJUST_MAX_MINUTES: number;
  PAY_AUTO_CONFIRM_HOURS: number;
  PAY_DISPUTE_WINDOW_HOURS: number;
  /** Stripe rejections of one worker transfer before payments.alert.raised (TRANSFER_REJECTED). */
  PAY_TRANSFER_ALERT_ATTEMPTS: number;
  OFFER_TTL_HOURS: number;
  RESERVATION_TTL_SECONDS: number;
  CONTACT_GRANT_AFTER_SHIFT_DAYS: number;
  FEATURE_PUBLIC_GIG_BOARD: boolean;
  FEATURE_SMS_NOTIFICATIONS: boolean;
  /** Hosts allowed for worker photos and restaurant logos (https only). Comma-separated in env. */
  IMAGE_URL_HOSTS: readonly string[];

  // Database
  DATABASE_URL: string;
  DIRECT_URL: string;

  // web
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET?: string;
  SMS_PROVIDER: "twilio" | "console";
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_VERIFY_SERVICE_SID?: string;
  TWILIO_MESSAGING_SERVICE_SID?: string;
  OTP_RATE_LIMIT_PER_PHONE_HOUR: number;
  OTP_RATE_LIMIT_PER_IP_HOUR: number;
  OTP_ALLOWED_COUNTRY_CODES: string;
  BOT_PROTECTION_ENABLED: boolean;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_CONNECT_WEBHOOK_SECRET?: string;
  STRIPE_LIVE_MODE_ALLOWED: boolean;
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: string;
  STRIPE_PRICE_ID_SMALL: string;
  STRIPE_PRICE_ID_MEDIUM: string;
  STRIPE_PRICE_ID_LARGE: string;
  /** Private Vercel Blob store (worker photos, restaurant logos; T1104). Absent = uploads disabled. */
  BLOB_READ_WRITE_TOKEN?: string;
  /** Demo only (T1704): a local folder that stands in for the Blob store; used only when NODE_ENV=development. */
  DEMO_BLOB_DIR?: string;

  // calendar
  ICS_MAX_BYTES: number;
  ICS_MAX_OCCURRENCES: number;
  ICS_WINDOW_PAST_DAYS: number;
  ICS_WINDOW_FUTURE_DAYS: number;
  FEED_TOKEN_PEPPER?: string;

  // marketplace
  GIGS_RATE_LIMIT_PER_IP_MINUTE: number;

  // notifications
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT: string;
  EMAIL_PROVIDER: "console" | "resend";
  EMAIL_API_KEY?: string;
  EMAIL_FROM?: string;
  SMS_DAILY_CAP_PER_USER: number;
}

/** Variables each service reads (shared + its switches + its own). */
const SHARED_VARS = [
  "NODE_ENV",
  "VERCEL_ENV",
  "APP_URL",
  "SERVICE_NAME",
  "SERVICE_JWT_PRIVATE_KEY",
  "SERVICE_PUBLIC_KEYS",
  "WORKFORCE_URL",
  "CALENDAR_URL",
  "MARKETPLACE_URL",
  "PAYMENTS_URL",
  "NOTIFICATIONS_URL",
  "CORE_URL",
  "CRON_SECRET",
  "EVENT_BUS",
  "QSTASH_TOKEN",
  "QSTASH_CURRENT_SIGNING_KEY",
  "QSTASH_NEXT_SIGNING_KEY",
  "QSTASH_URL",
] as const satisfies readonly (keyof EnvVars)[];

const DB_VARS = ["DATABASE_URL", "DIRECT_URL"] as const satisfies readonly (keyof EnvVars)[];

const SERVICE_VARS = {
  web: [
    ...SHARED_VARS,
    ...DB_VARS,
    "BETTER_AUTH_SECRET",
    "BETTER_AUTH_URL",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "SMS_PROVIDER",
    "TWILIO_ACCOUNT_SID",
    "TWILIO_AUTH_TOKEN",
    "TWILIO_VERIFY_SERVICE_SID",
    "OTP_RATE_LIMIT_PER_PHONE_HOUR",
    "OTP_RATE_LIMIT_PER_IP_HOUR",
    "OTP_ALLOWED_COUNTRY_CODES",
    "BOT_PROTECTION_ENABLED",
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "STRIPE_LIVE_MODE_ALLOWED",
    "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
    "STRIPE_PRICE_ID_SMALL",
    "STRIPE_PRICE_ID_MEDIUM",
    "STRIPE_PRICE_ID_LARGE",
    "BLOB_READ_WRITE_TOKEN",
    "DEMO_BLOB_DIR",
    // switches
    "PLATFORM_FEE_ENABLED",
    "PLATFORM_FEE_BPS",
    "PLATFORM_FEE_MIN_CENTS",
    "PLATFORM_FEE_MAX_CENTS",
    "SUBSCRIPTION_REQUIRED",
    "CONTACT_GRANT_AFTER_SHIFT_DAYS",
    "FEATURE_PUBLIC_GIG_BOARD",
    "IMAGE_URL_HOSTS",
  ],
  workforce: [...SHARED_VARS, ...DB_VARS],
  calendar: [
    ...SHARED_VARS,
    ...DB_VARS,
    "ICS_MAX_BYTES",
    "ICS_MAX_OCCURRENCES",
    "ICS_WINDOW_PAST_DAYS",
    "ICS_WINDOW_FUTURE_DAYS",
    "FEED_TOKEN_PEPPER",
    "RESERVATION_TTL_SECONDS",
  ],
  marketplace: [
    ...SHARED_VARS,
    ...DB_VARS,
    "GIGS_RATE_LIMIT_PER_IP_MINUTE",
    "MIN_HOURLY_RATE_CENTS",
    "OFFER_TTL_HOURS",
    "FEATURE_PUBLIC_GIG_BOARD",
    "IMAGE_URL_HOSTS",
  ],
  payments: [
    ...SHARED_VARS,
    ...DB_VARS,
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "STRIPE_CONNECT_WEBHOOK_SECRET",
    "STRIPE_LIVE_MODE_ALLOWED",
    "PLATFORM_FEE_ENABLED",
    "PLATFORM_FEE_BPS",
    "PLATFORM_FEE_MIN_CENTS",
    "PLATFORM_FEE_MAX_CENTS",
    "MIN_HOURLY_RATE_CENTS",
    "PAY_HOURS_ADJUST_MAX_MINUTES",
    "PAY_AUTO_CONFIRM_HOURS",
    "PAY_DISPUTE_WINDOW_HOURS",
    "PAY_TRANSFER_ALERT_ATTEMPTS",
  ],
  notifications: [
    ...SHARED_VARS,
    ...DB_VARS,
    "VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY",
    "VAPID_SUBJECT",
    "SMS_PROVIDER",
    "TWILIO_ACCOUNT_SID",
    "TWILIO_AUTH_TOKEN",
    "TWILIO_MESSAGING_SERVICE_SID",
    "EMAIL_PROVIDER",
    "EMAIL_API_KEY",
    "EMAIL_FROM",
    "SMS_DAILY_CAP_PER_USER",
    "FEATURE_SMS_NOTIFICATIONS",
  ],
} as const satisfies Record<ServiceName, readonly (keyof EnvVars)[]>;

export type VarsOf<S extends ServiceName> = (typeof SERVICE_VARS)[S][number];
export type EnvFor<S extends ServiceName> = Readonly<Pick<EnvVars, VarsOf<S>>>;

export class EnvError extends Error {
  /** Names of required variables that are not set. */
  readonly missing: string[];
  /** Names of variables that are set but fail validation. Never values. */
  readonly invalid: string[];

  constructor(message: string, missing: string[], invalid: string[]) {
    super(message);
    this.name = "EnvError";
    this.missing = missing;
    this.invalid = invalid;
  }
}

// ---------------------------------------------------------------------------
// Per-variable specs
// ---------------------------------------------------------------------------

type Requirement = true | { when: keyof EnvVars; is: string };

interface Spec {
  schema: z.ZodTypeAny;
  /** Short, value-free reason shown in the error message. */
  hint: string;
  /** Raw default, exactly as documented in docs/plan/env.md. */
  def?: string;
  secret?: boolean;
  req?: Requirement;
}

const BOOL_HINT = "must be true, false, 1 or 0";

const boolSchema = z
  .string()
  .transform((s) => s.toLowerCase())
  .pipe(z.enum(["true", "false", "1", "0"]))
  .transform((v) => v === "true" || v === "1");

const intSchema = (min: number, max = Number.MAX_SAFE_INTEGER) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));

const nonEmpty = z.string().min(1);

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

const httpUrl = z.string().refine(isHttpUrl);

const postgresUrl = z.string().regex(/^postgres(ql)?:\/\/\S+$/);

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.values(value).every((v) => typeof v === "string")
  );
}

const jsonStringRecord = z
  .string()
  .refine((s) => {
    try {
      return isStringRecord(JSON.parse(s));
    } catch {
      return false;
    }
  })
  .transform((s) => JSON.parse(s) as Record<string, string>);

const bool = (def: "true" | "false"): Spec => ({ schema: boolSchema, hint: BOOL_HINT, def });
const int = (min: number, def: number, max?: number): Spec => ({
  schema: intSchema(min, max),
  hint: max === undefined ? `must be an integer >= ${min}` : `must be an integer ${min}..${max}`,
  def: String(def),
});
const url = (req?: Requirement): Spec => ({ schema: httpUrl, hint: "must be an http(s) URL", req });
const dbUrl: Spec = {
  schema: postgresUrl,
  hint: "must start with postgres:// or postgresql://",
  req: true,
};
const text = (req?: Requirement): Spec => ({ schema: nonEmpty, hint: "must not be empty", req });
const secret = (req?: Requirement): Spec => ({
  schema: nonEmpty,
  hint: "must not be empty",
  secret: true,
  req,
});
const oneOf = (values: [string, ...string[]], def?: string, req?: Requirement): Spec => ({
  schema: z.enum(values as [string, ...string[]]),
  hint: `must be one of ${values.join(", ")}`,
  def,
  req,
});

// Exact host names (lower case after parsing), no scheme, no port, no wildcard.
const HOST_NAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const hostList = z
  .string()
  .transform((s) => s.split(",").map((h) => h.trim().toLowerCase()).filter((h) => h.length > 0))
  .pipe(z.array(z.string().regex(HOST_NAME)).min(1))
  .transform((hosts) => Object.freeze([...new Set(hosts)]));

const SPECS: { readonly [K in keyof EnvVars]-?: Spec } = {
  NODE_ENV: oneOf(["development", "test", "production"], "development"),
  VERCEL_ENV: oneOf(["development", "preview", "production"]),
  APP_URL: url(true),
  SERVICE_NAME: oneOf([...SERVICES]),
  SERVICE_JWT_PRIVATE_KEY: secret(true),
  SERVICE_PUBLIC_KEYS: {
    schema: jsonStringRecord,
    hint: "must be a JSON object of string values",
    def: "{}",
  },
  WORKFORCE_URL: url(),
  CALENDAR_URL: url(),
  MARKETPLACE_URL: url(),
  PAYMENTS_URL: url(),
  NOTIFICATIONS_URL: url(),
  CORE_URL: url(),
  CRON_SECRET: secret(true),
  EVENT_BUS: oneOf(["qstash", "memory"], "memory"),
  QSTASH_TOKEN: secret({ when: "EVENT_BUS", is: "qstash" }),
  QSTASH_CURRENT_SIGNING_KEY: secret({ when: "EVENT_BUS", is: "qstash" }),
  QSTASH_NEXT_SIGNING_KEY: secret({ when: "EVENT_BUS", is: "qstash" }),
  QSTASH_URL: url(),

  PLATFORM_FEE_ENABLED: bool("false"),
  PLATFORM_FEE_BPS: int(0, 0, 10000),
  PLATFORM_FEE_MIN_CENTS: int(0, 0),
  PLATFORM_FEE_MAX_CENTS: int(0, 0),
  SUBSCRIPTION_REQUIRED: bool("false"),
  MIN_HOURLY_RATE_CENTS: int(0, 0),
  PAY_HOURS_ADJUST_MAX_MINUTES: int(0, 120),
  PAY_AUTO_CONFIRM_HOURS: int(1, 24),
  PAY_DISPUTE_WINDOW_HOURS: int(1, 48),
  PAY_TRANSFER_ALERT_ATTEMPTS: int(1, 3, 20),
  OFFER_TTL_HOURS: int(1, 48),
  RESERVATION_TTL_SECONDS: int(1, 300, 600),
  CONTACT_GRANT_AFTER_SHIFT_DAYS: int(0, 7),
  FEATURE_PUBLIC_GIG_BOARD: bool("true"),
  FEATURE_SMS_NOTIFICATIONS: bool("true"),
  IMAGE_URL_HOSTS: {
    schema: hostList,
    hint: "must be a comma-separated list of host names",
    def: "lh3.googleusercontent.com",
  },

  DATABASE_URL: dbUrl,
  DIRECT_URL: dbUrl,

  // web
  BETTER_AUTH_SECRET: secret(true),
  BETTER_AUTH_URL: url(true),
  GOOGLE_CLIENT_ID: text(true),
  GOOGLE_CLIENT_SECRET: secret(true),
  SMS_PROVIDER: oneOf(["twilio", "console"], "console"),
  TWILIO_ACCOUNT_SID: text({ when: "SMS_PROVIDER", is: "twilio" }),
  TWILIO_AUTH_TOKEN: secret({ when: "SMS_PROVIDER", is: "twilio" }),
  TWILIO_VERIFY_SERVICE_SID: text({ when: "SMS_PROVIDER", is: "twilio" }),
  TWILIO_MESSAGING_SERVICE_SID: text({ when: "SMS_PROVIDER", is: "twilio" }),
  OTP_RATE_LIMIT_PER_PHONE_HOUR: int(1, 5),
  OTP_RATE_LIMIT_PER_IP_HOUR: int(1, 20),
  OTP_ALLOWED_COUNTRY_CODES: {
    schema: z.string().regex(/^\+\d{1,4}(,\+\d{1,4})*$/),
    hint: "must be a comma-separated list such as +1",
    def: "+1",
  },
  BOT_PROTECTION_ENABLED: bool("true"),
  STRIPE_SECRET_KEY: secret(true),
  STRIPE_WEBHOOK_SECRET: secret(true),
  STRIPE_CONNECT_WEBHOOK_SECRET: secret(true),
  STRIPE_LIVE_MODE_ALLOWED: bool("false"),
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: text(true),
  STRIPE_PRICE_ID_SMALL: text(true),
  STRIPE_PRICE_ID_MEDIUM: text(true),
  STRIPE_PRICE_ID_LARGE: text(true),
  // Optional everywhere: without it the upload actions answer "uploads disabled" and nothing else changes.
  BLOB_READ_WRITE_TOKEN: secret(),
  // Demo only: scripts/demo/setup.mjs sets it; the web app ignores it outside NODE_ENV=development.
  DEMO_BLOB_DIR: text(),

  // calendar
  ICS_MAX_BYTES: int(1, 1048576),
  ICS_MAX_OCCURRENCES: int(1, 5000),
  ICS_WINDOW_PAST_DAYS: int(1, 7),
  ICS_WINDOW_FUTURE_DAYS: int(1, 90),
  FEED_TOKEN_PEPPER: secret(true),

  // marketplace
  GIGS_RATE_LIMIT_PER_IP_MINUTE: int(1, 60),

  // notifications
  VAPID_PUBLIC_KEY: text(true),
  VAPID_PRIVATE_KEY: secret(true),
  VAPID_SUBJECT: text(true),
  EMAIL_PROVIDER: oneOf(["console", "resend"], "console"),
  EMAIL_API_KEY: secret({ when: "EMAIL_PROVIDER", is: "resend" }),
  EMAIL_FROM: text({ when: "EMAIL_PROVIDER", is: "resend" }),
  SMS_DAILY_CAP_PER_USER: int(0, 5),
};

/** One row per variable a service reads: for docs/env.md and deploy tooling. Never contains values. */
export interface EnvManifestEntry {
  name: string;
  /** Holds a credential: store as a Sensitive variable in Vercel. Database URLs embed passwords. */
  sensitive: boolean;
  /** true, or the switch that makes it required ("SMS_PROVIDER=twilio"); false when optional. */
  required: boolean | string;
  default?: string;
}

export function envManifest(service: ServiceName): EnvManifestEntry[] {
  return SERVICE_VARS[service].map((name) => {
    const spec: Spec = SPECS[name];
    const required = spec.req === true ? true : spec.req ? `${spec.req.when}=${spec.req.is}` : false;
    return {
      name,
      sensitive: spec.secret === true || spec === dbUrl,
      required,
      ...(spec.def !== undefined ? { default: spec.def } : {}),
    };
  });
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

const cache = new Map<ServiceName, unknown>();

/**
 * Returns the validated, frozen configuration for one service.
 * Results are cached per service only when `source` is `process.env`.
 * Throws EnvError listing every missing or invalid variable at once.
 */
export function getEnv<S extends ServiceName>(service: S, source: Source = process.env): EnvFor<S> {
  if (!(SERVICES as readonly string[]).includes(service)) {
    throw new Error(`Unknown service: ${String(service)}`);
  }
  const useCache = source === process.env;
  if (useCache && cache.has(service)) {
    return cache.get(service) as EnvFor<S>;
  }
  const result = resolve(service, source) as EnvFor<S>;
  if (useCache) {
    cache.set(service, result);
  }
  return result;
}

function resolve(service: ServiceName, source: Source): Record<string, unknown> {
  const names: readonly (keyof EnvVars)[] = SERVICE_VARS[service];
  const missing: string[] = [];
  const invalid: { name: string; reason: string }[] = [];
  const out: Record<string, unknown> = {};

  // Raw value with the documented default applied. Empty string counts as unset.
  const valueOf = (name: keyof EnvVars): string | undefined => {
    const raw = source[name];
    if (raw !== undefined && raw !== "") return raw;
    return SPECS[name].def;
  };

  const isRequired = (spec: Spec): boolean =>
    spec.req === true || (spec.req !== undefined && typeof spec.req === "object" && valueOf(spec.req.when) === spec.req.is);

  const isTest = valueOf("NODE_ENV") === "test";

  for (const name of new Set(names)) {
    const spec = SPECS[name];

    if (name === "SERVICE_NAME") {
      // Defaults to the requested service; an explicit value must match it.
      const raw = source.SERVICE_NAME || service;
      if (raw === service) {
        out[name] = service;
      } else {
        invalid.push({ name, reason: `must equal the requested service "${service}"` });
      }
      continue;
    }

    const raw = valueOf(name);
    if (raw === undefined) {
      // Secrets may be absent only under NODE_ENV=test.
      if (isRequired(spec) && !(spec.secret && isTest)) {
        missing.push(name);
      }
      continue;
    }

    const parsed = spec.schema.safeParse(raw);
    if (parsed.success) {
      out[name] = parsed.data;
    } else {
      // Deliberately ignore zod's own message: it can echo the received value.
      invalid.push({ name, reason: spec.hint });
    }
  }

  // Stripe live-mode guard. Applies only to services that read STRIPE_SECRET_KEY.
  if (
    (names as readonly string[]).includes("STRIPE_SECRET_KEY") &&
    /^(sk|rk)_live_/.test(valueOf("STRIPE_SECRET_KEY") ?? "") &&
    out.STRIPE_LIVE_MODE_ALLOWED !== true
  ) {
    invalid.push({ name: "STRIPE_SECRET_KEY", reason: "live Stripe key refused" });
  }

  if (missing.length > 0 || invalid.length > 0) {
    const parts = [
      ...missing.map((name) => `${name} is missing`),
      ...invalid.map(({ name, reason }) => `${name} is invalid (${reason})`),
    ];
    throw new EnvError(
      `Invalid configuration for service "${service}": ${parts.join("; ")}`,
      missing,
      invalid.map((i) => i.name),
    );
  }

  if (isStringRecord(out.SERVICE_PUBLIC_KEYS)) {
    Object.freeze(out.SERVICE_PUBLIC_KEYS);
  }
  return Object.freeze(out);
}
