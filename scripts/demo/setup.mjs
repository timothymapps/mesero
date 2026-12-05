// Local demo, step 1 of 2: `node scripts/demo/setup.mjs` (then `node scripts/demo/run.mjs`).
// Creates a separate local database (mesero_demo), generates demo-only keys and secrets into .demo/ (git-ignored;
// never printed), validates every service's environment with @mesero/env, applies all migrations, seeds Core with
// fake restaurants and workers, and enqueues the events the seed did not emit. With Stripe TEST keys in
// .demo/stripe.env it also tops up the test platform balance (stripe-topup.mjs) so E6's worker payout can be paid.
// Needs a local Postgres with a superuser `postgres` reachable without a password (DEMO_PG, default below).
// Re-runnable: keeps existing keys; pass --reset to drop and recreate the demo database.
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { topUpTestBalance } from './stripe-topup.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const demoDir = join(root, '.demo');
const PG = process.env.DEMO_PG ?? 'postgresql://postgres@localhost:54329';
const DB = 'mesero_demo';
const reset = process.argv.includes('--reset');

export const APPS = {
  web: { port: 3000, schema: 'core' },
  workforce: { port: 3002, schema: 'workforce' },
  calendar: { port: 3003, schema: 'calendar' },
  marketplace: { port: 3004, schema: 'marketplace' },
  payments: { port: 3005, schema: 'payments' },
  notifications: { port: 3006, schema: 'notifications' },
};
export const RELAY_PORT = 8288;

const reqFrom = (dir) => createRequire(join(root, dir, 'package.json'));
const { Client } = reqFrom('apps/web')('pg');

async function secrets() {
  const file = join(demoDir, 'secrets.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const jose = await import(pathToFileURL(reqFrom('packages/service-auth').resolve('jose')).href);
  const webpush = reqFrom('apps/notifications')('web-push');
  const keys = {};
  for (const app of Object.keys(APPS)) {
    const { privateKey, publicKey } = await jose.generateKeyPair('ES256', { extractable: true });
    keys[app] = { priv: await jose.exportPKCS8(privateKey), pub: await jose.exportSPKI(publicKey) };
  }
  const rnd = () => randomBytes(32).toString('base64url');
  const s = {
    keys,
    cron: rnd(),
    betterAuth: rnd(),
    qstashCurrent: rnd(),
    qstashNext: rnd(),
    feedPepper: rnd(),
    vapid: webpush.generateVAPIDKeys(),
  };
  mkdirSync(demoDir, { recursive: true });
  writeFileSync(file, JSON.stringify(s), { mode: 0o600 });
  return s;
}

/**
 * Your Stripe TEST keys, if you pasted them into .demo/stripe.env (git-ignored; see DEMO.md §5). Only these names
 * are read; anything else in the file is ignored. Live keys are refused here as well as by @mesero/env.
 */
const STRIPE_NAMES = ['STRIPE_SECRET_KEY', 'NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_CONNECT_WEBHOOK_SECRET'];
export function stripeKeys() {
  const file = join(demoDir, 'stripe.env');
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.+?)\s*$/);
    if (m && STRIPE_NAMES.includes(m[1]) && !m[2].startsWith('<')) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  if (Object.values(out).some((v) => /^(sk|rk|pk)_live_/.test(v))) throw new Error('.demo/stripe.env holds a LIVE key; the demo uses test mode only');
  return out;
}

/** Your Vercel Blob token, if pasted into .demo/blob.env (git-ignored; docs/deploy.md §8). Web only; never printed. */
export function blobToken() {
  const file = join(demoDir, 'blob.env');
  if (!existsSync(file)) return undefined;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*BLOB_READ_WRITE_TOKEN\s*=\s*(.+?)\s*$/);
    if (m && !m[1].startsWith('<')) return m[1].replace(/^["']|["']$/g, '');
  }
  return undefined;
}

/** The full environment for one app. Values not set here fall through to the app's own .env files (Next/dotenv
 * never override variables that are already set), e.g. your local Google OAuth client for web. */
export function envFor(app, s) {
  const url = (a) => `http://localhost:${APPS[a].port}`;
  const db = `${PG}/${DB}?schema=${APPS[app].schema}`;
  const env = {
    NODE_ENV: 'development',
    SERVICE_NAME: app,
    APP_URL: url(app),
    SERVICE_JWT_PRIVATE_KEY: s.keys[app].priv,
    SERVICE_PUBLIC_KEYS: JSON.stringify(Object.fromEntries(Object.keys(APPS).map((a) => [a, s.keys[a].pub]))),
    CORE_URL: url('web'),
    WORKFORCE_URL: url('workforce'),
    CALENDAR_URL: url('calendar'),
    MARKETPLACE_URL: url('marketplace'),
    PAYMENTS_URL: url('payments'),
    NOTIFICATIONS_URL: url('notifications'),
    CRON_SECRET: s.cron,
    EVENT_BUS: 'qstash',
    QSTASH_URL: `http://localhost:${RELAY_PORT}`,
    QSTASH_TOKEN: 'demo',
    QSTASH_CURRENT_SIGNING_KEY: s.qstashCurrent,
    QSTASH_NEXT_SIGNING_KEY: s.qstashNext,
    DATABASE_URL: db,
    DIRECT_URL: db,
    FEATURE_PUBLIC_GIG_BOARD: 'true',
    // Stripe stays unconfigured in the demo (no keys leave your machine; payment screens show their error states).
    STRIPE_SECRET_KEY: 'sk_test_demo_not_configured',
    STRIPE_WEBHOOK_SECRET: 'whsec_demo_not_configured',
    STRIPE_CONNECT_WEBHOOK_SECRET: 'whsec_demo_not_configured',
  };
  if (app === 'web') {
    Object.assign(env, {
      BETTER_AUTH_SECRET: s.betterAuth,
      BETTER_AUTH_URL: url('web'),
      SMS_PROVIDER: 'console', // the sign-in code is printed in .demo/logs/web.log; no SMS is sent
      BOT_PROTECTION_ENABLED: 'false',
      OTP_RATE_LIMIT_PER_PHONE_HOUR: '50',
      OTP_RATE_LIMIT_PER_IP_HOUR: '200',
      NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_test_demo_not_configured',
      STRIPE_PRICE_ID_SMALL: 'price_demo_small',
      STRIPE_PRICE_ID_MEDIUM: 'price_demo_medium',
      STRIPE_PRICE_ID_LARGE: 'price_demo_large',
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: s.vapid.publicKey,
    });
  }
  // Uploads (T1104): the private Blob store's token, web only. Without it uploads are disabled and pages show initials.
  if (app === 'web') {
    const token = blobToken();
    if (token) env.BLOB_READ_WRITE_TOKEN = token;
  }
  // Real Stripe test keys replace the placeholders when present (web and payments only).
  if (app === 'web' || app === 'payments') {
    const k = stripeKeys();
    for (const name of STRIPE_NAMES) if (k[name] && name in env) env[name] = k[name];
    if (app === 'web' && k.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = k.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  }
  if (app === 'calendar') env.FEED_TOKEN_PEPPER = s.feedPepper;
  if (app === 'notifications') {
    Object.assign(env, {
      VAPID_PUBLIC_KEY: s.vapid.publicKey,
      VAPID_PRIVATE_KEY: s.vapid.privateKey,
      VAPID_SUBJECT: 'mailto:demo@mesero.invalid',
      SMS_PROVIDER: 'console',
      FEATURE_SMS_NOTIFICATIONS: 'true',
    });
  }
  return env;
}

async function sql(database, text) {
  const c = new Client({ connectionString: `${PG}/${database}` });
  await c.connect();
  try {
    return await c.query(text);
  } finally {
    await c.end();
  }
}

function run(cmd, cwd, env) {
  console.log(`  $ ${cmd}  (${cwd.replace(root, '.')})`);
  execSync(cmd, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'inherit', 'inherit'] });
}

async function main() {
  const s = await secrets();

  // Validate each service's env (web's Google values may come from your apps/web/.env.local, so fake them here).
  const { getEnv } = await import(new URL('../../packages/env/src/index.ts', import.meta.url).href);
  for (const app of Object.keys(APPS)) {
    getEnv(app, { GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'x', ...envFor(app, s) });
  }
  console.log('env: all six services validate');

  const exists = (await sql('postgres', `SELECT 1 FROM pg_database WHERE datname = '${DB}'`)).rowCount > 0;
  if (exists && reset) await sql('postgres', `DROP DATABASE ${DB} WITH (FORCE)`);
  if (!exists || reset) await sql('postgres', `CREATE DATABASE ${DB}`);
  await sql(DB, readFileSync(join(root, 'infra/sql/00_extensions.sql'), 'utf8'));
  console.log(`database: ${DB} ready`);

  for (const app of Object.keys(APPS)) run('pnpm exec prisma migrate deploy', join(root, 'apps', app), envFor(app, s));
  run('pnpm exec prisma db seed', join(root, 'apps/web'), envFor('web', s));
  run('pnpm exec tsx prisma/demo-backfill.ts', join(root, 'apps/web'), envFor('web', s));
  const StripeSdk = reqFrom('apps/payments')('stripe');
  await topUpTestBalance(stripeKeys(), { makeStripe: (key) => new (StripeSdk.default ?? StripeSdk)(key) });
  console.log('\nSetup done. Next: node scripts/demo/run.mjs');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  });
}
