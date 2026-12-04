import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EnvError, envManifest, getEnv, type Source } from "./index";

// Fake values only. None of these are real credentials.
const FULL: Source = {
  NODE_ENV: "production",
  APP_URL: "https://app.example.test",
  SERVICE_JWT_PRIVATE_KEY: "fake-jwt-private",
  CRON_SECRET: "fake-cron",
  DATABASE_URL: "postgres://user:pass@localhost:5432/db",
  DIRECT_URL: "postgresql://user:pass@localhost:5432/db",
  BETTER_AUTH_SECRET: "fake-auth-secret",
  BETTER_AUTH_URL: "https://app.example.test",
  GOOGLE_CLIENT_ID: "fake-google-id",
  GOOGLE_CLIENT_SECRET: "fake-google-secret",
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_fake",
  STRIPE_SECRET_KEY: "sk_test_fake",
  STRIPE_WEBHOOK_SECRET: "whsec_fake",
  STRIPE_CONNECT_WEBHOOK_SECRET: "whsec_fake_connect",
  STRIPE_PRICE_ID_SMALL: "price_small_fake",
  STRIPE_PRICE_ID_MEDIUM: "price_medium_fake",
  STRIPE_PRICE_ID_LARGE: "price_large_fake",
  FEED_TOKEN_PEPPER: "fake-pepper",
  VAPID_PUBLIC_KEY: "fake-vapid-public",
  VAPID_PRIVATE_KEY: "fake-vapid-private",
  VAPID_SUBJECT: "https://app.example.test",
  TWILIO_ACCOUNT_SID: "fake-sid",
  TWILIO_AUTH_TOKEN: "fake-twilio-token",
  TWILIO_VERIFY_SERVICE_SID: "fake-verify",
  TWILIO_MESSAGING_SERVICE_SID: "fake-messaging",
};

const withEnv = (overrides: Source, base: Source = FULL): Source => ({ ...base, ...overrides });

describe("defaults", () => {
  it("applies documented defaults for product switches", () => {
    const env = getEnv("payments", withEnv({}));
    expect(env.PLATFORM_FEE_ENABLED).toBe(false);
    expect(env.PLATFORM_FEE_BPS).toBe(0);
    expect(env.PAY_AUTO_CONFIRM_HOURS).toBe(24);
    expect(env.PAY_DISPUTE_WINDOW_HOURS).toBe(48);
    expect(env.PAY_HOURS_ADJUST_MAX_MINUTES).toBe(120);
    expect(env.STRIPE_LIVE_MODE_ALLOWED).toBe(false);
    expect(env.EVENT_BUS).toBe("memory");
    expect(env.SERVICE_NAME).toBe("payments");
  });

  it("applies feature defaults for web", () => {
    const env = getEnv("web", withEnv({}));
    expect(env.SUBSCRIPTION_REQUIRED).toBe(false);
    expect(env.FEATURE_PUBLIC_GIG_BOARD).toBe(true);
    expect(env.SMS_PROVIDER).toBe("console");
  });

  it("applies the calendar reservation default", () => {
    expect(getEnv("calendar", withEnv({})).RESERVATION_TTL_SECONDS).toBe(300);
  });
});

describe("booleans", () => {
  it('treats the string "false" as false', () => {
    const env = getEnv("web", withEnv({ FEATURE_PUBLIC_GIG_BOARD: "false" }));
    expect(env.FEATURE_PUBLIC_GIG_BOARD).toBe(false);
  });

  it("accepts case-insensitive true/false/1/0", () => {
    expect(getEnv("web", withEnv({ SUBSCRIPTION_REQUIRED: "TRUE" })).SUBSCRIPTION_REQUIRED).toBe(true);
    expect(getEnv("web", withEnv({ SUBSCRIPTION_REQUIRED: "0" })).SUBSCRIPTION_REQUIRED).toBe(false);
    expect(getEnv("web", withEnv({ SUBSCRIPTION_REQUIRED: "1" })).SUBSCRIPTION_REQUIRED).toBe(true);
  });

  it("rejects a non-boolean value and names the variable", () => {
    let caught: unknown;
    try {
      getEnv("payments", withEnv({ PLATFORM_FEE_ENABLED: "yes" }));
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(EnvError);
    expect((caught as EnvError).invalid).toEqual(["PLATFORM_FEE_ENABLED"]);
  });
});

describe("integers", () => {
  it("rejects fee bps above 10000", () => {
    expect(() => getEnv("payments", withEnv({ PLATFORM_FEE_BPS: "10001" }))).toThrow(EnvError);
  });

  it("rejects negative fee bps", () => {
    expect(() => getEnv("payments", withEnv({ PLATFORM_FEE_BPS: "-1" }))).toThrow(EnvError);
  });

  it("accepts fee bps at the boundary and coerces to a number", () => {
    const env = getEnv("payments", withEnv({ PLATFORM_FEE_BPS: "10000" }));
    expect(env.PLATFORM_FEE_BPS).toBe(10000);
  });

  it("rejects reservation TTL above the 600 second hard max", () => {
    expect(() => getEnv("calendar", withEnv({ RESERVATION_TTL_SECONDS: "601" }))).toThrow(EnvError);
  });
});

describe("URLs", () => {
  it("rejects a non-http APP_URL", () => {
    let caught: unknown;
    try {
      getEnv("web", withEnv({ APP_URL: "ftp://files.example.test" }));
    } catch (err) {
      caught = err;
    }
    expect((caught as EnvError).invalid).toEqual(["APP_URL"]);
  });

  it("rejects a database URL that is not postgres", () => {
    let caught: unknown;
    try {
      getEnv("workforce", withEnv({ DATABASE_URL: "mysql://localhost/db" }));
    } catch (err) {
      caught = err;
    }
    expect((caught as EnvError).invalid).toEqual(["DATABASE_URL"]);
  });
});

describe("Stripe live-mode guard", () => {
  it("refuses a live key when STRIPE_LIVE_MODE_ALLOWED is not true", () => {
    let caught: unknown;
    try {
      getEnv("payments", withEnv({ STRIPE_SECRET_KEY: "sk_live_fake" }));
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(EnvError);
    expect((caught as EnvError).invalid).toEqual(["STRIPE_SECRET_KEY"]);
    expect((caught as EnvError).message).toContain("live Stripe key refused");
  });

  it("refuses a live restricted key (rk_live_) too", () => {
    expect(() => getEnv("payments", withEnv({ STRIPE_SECRET_KEY: "rk_live_fake" }))).toThrow(
      "live Stripe key refused",
    );
  });

  it("accepts test keys", () => {
    expect(getEnv("payments", withEnv({ STRIPE_SECRET_KEY: "sk_test_fake" })).STRIPE_SECRET_KEY).toBe(
      "sk_test_fake",
    );
  });

  it("allows a live key when STRIPE_LIVE_MODE_ALLOWED=true", () => {
    const env = getEnv(
      "payments",
      withEnv({ STRIPE_SECRET_KEY: "sk_live_fake", STRIPE_LIVE_MODE_ALLOWED: "true" }),
    );
    expect(env.STRIPE_SECRET_KEY).toBe("sk_live_fake");
  });
});

describe("EVENT_BUS=qstash", () => {
  it("requires all three QSTASH variables", () => {
    let caught: unknown;
    try {
      getEnv("web", withEnv({ EVENT_BUS: "qstash" }));
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(EnvError);
    expect((caught as EnvError).missing).toEqual([
      "QSTASH_TOKEN",
      "QSTASH_CURRENT_SIGNING_KEY",
      "QSTASH_NEXT_SIGNING_KEY",
    ]);
  });

  it("does not require QSTASH variables on the memory bus", () => {
    expect(() => getEnv("web", withEnv({ EVENT_BUS: "memory" }))).not.toThrow();
  });
});

describe("error reporting", () => {
  it("reports a missing required variable by name", () => {
    const source = withEnv({});
    delete source.DATABASE_URL;
    let caught: unknown;
    try {
      getEnv("workforce", source);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(EnvError);
    expect((caught as EnvError).missing).toContain("DATABASE_URL");
    expect((caught as EnvError).message).toContain("DATABASE_URL");
  });

  it("lists every missing and invalid variable in one error", () => {
    const source = withEnv({ PLATFORM_FEE_BPS: "99999", APP_URL: "nope" });
    delete source.DIRECT_URL;
    delete source.CRON_SECRET;
    let caught: unknown;
    try {
      getEnv("payments", source);
    } catch (err) {
      caught = err;
    }
    const error = caught as EnvError;
    expect(error.missing).toEqual(expect.arrayContaining(["DIRECT_URL", "CRON_SECRET"]));
    expect(error.invalid).toEqual(expect.arrayContaining(["PLATFORM_FEE_BPS", "APP_URL"]));
  });

  it("never includes a secret value in the error message", () => {
    const secretValue = "hunter2-very-secret-value";
    const source = withEnv({
      DATABASE_URL: `mysql://admin:${secretValue}@db.example.test/app`,
      STRIPE_SECRET_KEY: `sk_live_${secretValue}`,
      PLATFORM_FEE_BPS: `not-a-number-${secretValue}`,
    });
    let message = "";
    try {
      getEnv("payments", source);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain("DATABASE_URL");
    expect(message).toContain("STRIPE_SECRET_KEY");
    expect(message).not.toContain(secretValue);
  });
});

describe("secrets in NODE_ENV=test", () => {
  it("allows a missing secret under NODE_ENV=test", () => {
    const source = withEnv({ NODE_ENV: "test" });
    delete source.BETTER_AUTH_SECRET;
    const env = getEnv("web", source);
    expect(env.BETTER_AUTH_SECRET).toBeUndefined();
  });

  it("requires the same secret outside NODE_ENV=test", () => {
    const source = withEnv({ NODE_ENV: "development" });
    delete source.BETTER_AUTH_SECRET;
    expect(() => getEnv("web", source)).toThrow(EnvError);
  });
});

describe("per-service isolation", () => {
  it("gives web its own variables, including BETTER_AUTH_SECRET", () => {
    const env = getEnv("web", withEnv({}));
    expect(env.BETTER_AUTH_SECRET).toBe("fake-auth-secret");
  });

  it("does not expose web-only variables to workforce", () => {
    const env = getEnv("workforce", withEnv({})) as Record<string, unknown>;
    expect("BETTER_AUTH_SECRET" in env).toBe(false);
    expect("STRIPE_SECRET_KEY" in env).toBe(false);
    expect("DATABASE_URL" in env).toBe(true);
  });

  it("returns a frozen object", () => {
    const env = getEnv("calendar", withEnv({}));
    expect(Object.isFrozen(env)).toBe(true);
  });
});

describe("caching", () => {
  const saved: Source = {};
  beforeEach(() => {
    for (const key of Object.keys(FULL)) {
      saved[key] = process.env[key];
      process.env[key] = FULL[key];
    }
  });
  afterEach(() => {
    for (const key of Object.keys(FULL)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it("returns the same object for process.env on repeated calls", () => {
    expect(getEnv("notifications")).toBe(getEnv("notifications"));
  });

  it("does not cache results for a custom source", () => {
    const source = withEnv({});
    const first = getEnv("notifications", source);
    const second = getEnv("notifications", source);
    expect(first).not.toBe(second);
    expect(first).toEqual(second);
  });
});

describe("service name", () => {
  it("rejects a SERVICE_NAME that differs from the requested service", () => {
    expect(() => getEnv("web", withEnv({ SERVICE_NAME: "payments" }))).toThrow(EnvError);
  });
});

describe("IMAGE_URL_HOSTS", () => {
  it("defaults to Google profile photos for marketplace and web", () => {
    expect(getEnv("marketplace", withEnv({})).IMAGE_URL_HOSTS).toEqual(["lh3.googleusercontent.com"]);
    expect(getEnv("web", withEnv({})).IMAGE_URL_HOSTS).toEqual(["lh3.googleusercontent.com"]);
  });

  it("parses a comma-separated list (trimmed, lower case, deduplicated)", () => {
    const env = getEnv("marketplace", withEnv({ IMAGE_URL_HOSTS: " lh3.googleusercontent.com, ABC.public.blob.vercel-storage.com ,lh3.googleusercontent.com," }));
    expect(env.IMAGE_URL_HOSTS).toEqual(["lh3.googleusercontent.com", "abc.public.blob.vercel-storage.com"]);
  });

  it.each(["https://lh3.googleusercontent.com", "*.example.com", "example.com:443", "localhost", ",", "a b.com"])(
    "refuses %s by name only",
    (value) => {
      try {
        getEnv("marketplace", withEnv({ IMAGE_URL_HOSTS: value }));
        expect.unreachable();
      } catch (e) {
        expect(e).toBeInstanceOf(EnvError);
        expect((e as EnvError).invalid).toEqual(["IMAGE_URL_HOSTS"]);
        expect((e as Error).message).not.toContain(value === "," ? "\u0000" : value);
      }
    },
  );
});

describe("BLOB_READ_WRITE_TOKEN (T1104)", () => {
  it("is optional for web (uploads disabled without it) and read by web only", () => {
    expect(getEnv("web", withEnv({})).BLOB_READ_WRITE_TOKEN).toBeUndefined();
    expect(getEnv("web", withEnv({ BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_fake" })).BLOB_READ_WRITE_TOKEN).toBe("vercel_blob_rw_fake");
    const others = getEnv("marketplace", withEnv({ BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_fake" })) as Record<string, unknown>;
    expect(others.BLOB_READ_WRITE_TOKEN).toBeUndefined();
  });

  it("is listed as Sensitive for web only", () => {
    const web = envManifest("web").find((e) => e.name === "BLOB_READ_WRITE_TOKEN");
    expect(web).toEqual({ name: "BLOB_READ_WRITE_TOKEN", sensitive: true, required: false });
    for (const service of ["workforce", "calendar", "marketplace", "payments", "notifications"] as const) {
      expect(envManifest(service).some((e) => e.name === "BLOB_READ_WRITE_TOKEN")).toBe(false);
    }
  });
});
