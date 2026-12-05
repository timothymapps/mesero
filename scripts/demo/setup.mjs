// Local demo, step 1 of 2: `node scripts/demo/setup.mjs` (then `node scripts/demo/run.mjs`).
// Creates a separate local database (mesero_demo), generates demo-only keys and secrets into .demo/ (git-ignored;
// never printed), validates every service's environment with @mesero/env, applies all migrations, seeds Core with
// fake restaurants and workers, and enqueues the events the seed did not emit. With Stripe TEST keys in
// .demo/stripe.env it also tops up the test platform balance (stripe-topup.mjs) so E6's worker payout can be paid.
// Needs a local Postgres with a superuser `postgres` reachable without a password (DEMO_PG, default below).
// Seeds cuisines and placeholder photos (T1704, profiles.mjs): drawn locally, written to .demo/blobs (the demo's stand-in
// for the private Blob store; no download, no Blob token), before the event backfill.
// Re-runnable: keeps existing keys; pass --reset to drop and recreate the demo database.
// `--dry-run` prints the files and rows it would create; it reads and writes nothing (no .demo files, no database).
// It refuses a DEMO_PG that is not a postgres URL on localhost or 127.0.0.1, the same as a real run.
// `--demo3` (T1502, DEMO3.md) also adds La Placita's extra staff to Core before the event backfill: 6 users with fake
// 555-01xx demo phones, their ACTIVE STAFF memberships and HIRE grants (demo3.mjs coreRows). Shifts, availability and
// the overlapping gig need the running apps: `node scripts/demo/demo3.mjs` writes them once run.mjs is up.
// `--demo3 --dry-run` lists those rows and the demo3.mjs plan as well.
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { topUpTestBalance } from './stripe-topup.mjs';
import { FACE_OF, MENUS, NO_GALLERY, RESTAURANT_CUISINES, WORKER_CUISINES, planImages, renderWebp } from './profiles.mjs';
import { coreRows as demo3CoreRows, describePlan as describeDemo3, planDemo3 } from './demo3.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const demoDir = join(root, '.demo');
const blobDir = join(demoDir, 'blobs'); // the demo's stand-in for the private Blob store (T1704), git-ignored
const PG = process.env.DEMO_PG ?? 'postgresql://postgres@localhost:54329';
const DB = 'mesero_demo';
const reset = process.argv.includes('--reset');
const dryRun = process.argv.includes('--dry-run');
const demo3 = process.argv.includes('--demo3');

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
    // T1704: the seeded and uploaded images go to .demo/blobs, not to the Blob store (the web app prefers this folder
    // in development, so no demo image is ever written to a real store).
    env.DEMO_BLOB_DIR = blobDir;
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

/**
 * The guard for the demo database server (T1704 made it explicit; the shift-gig helper has the same rule): a postgres(ql)
 * URL on localhost or 127.0.0.1, no `host` override, no database in the URL (setup always uses mesero_demo). Throws
 * without echoing the URL, which can hold a password.
 */
export function assertLocalDemoServer(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new Error('refusing to run: DEMO_PG is not a postgres URL on localhost or 127.0.0.1');
  }
  const local = ['localhost', '127.0.0.1'].includes(u.hostname);
  const scheme = u.protocol === 'postgres:' || u.protocol === 'postgresql:';
  if (!scheme || !local || u.searchParams.has('host') || (u.pathname !== '' && u.pathname !== '/')) {
    throw new Error('refusing to run: DEMO_PG must be a postgres URL on localhost or 127.0.0.1 (the demo database is mesero_demo)');
  }
  return u.hostname;
}

/** The seeded id for demo rows (apps/web/prisma/seed.ts uses the same pattern). */
const seedId = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** La Placita and its owner Carmen, as apps/web/prisma/seed.ts creates them (used by the dry run, which reads nothing). */
const LA_PLACITA = { name: 'La Placita', id: seedId(100), ownerId: seedId(2) };
const DEMO_WORKERS = [10, 11, 12, 13, 14, 15].map((n) => ({ n, userId: seedId(n) }));

const hasFaceFile = (n) => FACE_OF[n] !== undefined && existsSync(join(root, `apps/web/public/demo/faces/face-${FACE_OF[n]}.avif`));
const reqWeb = reqFrom('apps/web');

/**
 * Writes the placeholder files (overwriting a previous run's, these are demo files) and returns the rows to insert.
 * `images` comes from planImages; `dryRun` renders in memory only and writes nothing.
 */
async function renderImages(images, { write }) {
  const sharp = reqWeb('sharp');
  const out = [];
  for (const img of images) {
    const bytes = await renderWebp(sharp, img.svg, img.px);
    if (write) {
      const file = join(blobDir, img.pathname);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, bytes);
    }
    out.push({ ...img, bytes: bytes.length });
  }
  return out;
}

const cuisineList = (codes) => `[${codes.join(', ')}]`;

/** Dry run: lists the files and rows setup would create. Reads nothing and writes nothing (no .demo, no database). */
async function dryRunPlan() {
  console.log('dry run: nothing is written (no .demo files, no database change)');
  console.log(`database: ${DB} on ${assertLocalDemoServer(PG)} (guard passed)`);
  const images = planImages({
    restaurants: [LA_PLACITA],
    workers: DEMO_WORKERS.map((w) => ({ ...w, hasFace: hasFaceFile(w.n) })),
  });
  const rendered = await renderImages(images, { write: false });
  console.log(`\nimage files under .demo/blobs/ (${rendered.length}, rendered in memory, bytes after WebP):`);
  for (const img of rendered) {
    console.log(`  ${img.kind.padEnd(7)} ${img.pathname.padEnd(46)} ${String(img.px).padStart(5)}px ${String(img.bytes).padStart(7)} B  ${img.label}`);
  }
  console.log(`\nrows (${DB}):`);
  console.log(`  core.stored_image        ${rendered.length} rows (ON CONFLICT DO NOTHING; ids derived from labels)`);
  console.log(`  core.restaurant          La Placita: cuisine_types ${cuisineList(RESTAURANT_CUISINES['La Placita'])}, place_photo_urls 2, menu_url 1, version + 1`);
  console.log(`                           Café Mallorca: looked up when setup runs; seeded only if it exists (not checked in a dry run)`);
  console.log(`  marketplace.worker_profile  existing rows only: cuisine_types, gallery_urls, photo_url when unset`);
  for (const w of DEMO_WORKERS) {
    const photo = hasFaceFile(w.n) ? 'real face kept' : 'generated photo';
    const gallery = NO_GALLERY.includes(w.n) ? 'no gallery' : 'gallery 2';
    console.log(`    user ${String(w.n).padStart(2)}: cuisines ${cuisineList(WORKER_CUISINES[w.n])}, ${photo}, ${gallery}`);
  }
  console.log(`  menu lines (La Placita): ${MENUS['La Placita'].map(([dish]) => dish).join(' · ')}`);
  if (demo3) dryRunDemo3();
  console.log('\nnothing above was written. Run without --dry-run to create it.');
}

/** The --demo3 part of the dry run: the Core rows setup would add, then the demo3.mjs plan (names and times, no phones). */
function dryRunDemo3() {
  const rows = demo3CoreRows();
  console.log(`\nDEMO3 (--demo3): La Placita's week in Horario`);
  console.log(`core rows (${DB}, before the event backfill; ON CONFLICT DO NOTHING):`);
  console.log(`  core.user           ${rows.length} new staff, fake 555-01xx demo phones (verified), terms accepted: ${rows.map((r) => r.user.name).join(', ')}`);
  console.log(`  core.membership     ${rows.length} ACTIVE STAFF at La Placita (PERMANENT); Ana and José are ACTIVE from the seed`);
  console.log(`  core.contact_grant  ${rows.length} HIRE grants (as the seed gives hired staff)`);
  for (const line of describeDemo3(planDemo3(new Date()))) console.log(line);
}

/** The Core TERMS_VERSION (apps/web/src/constants/legal.ts), so the DEMO3 staff are not asked to accept the terms again. */
function termsVersion() {
  const m = readFileSync(join(root, 'apps/web/src/constants/legal.ts'), 'utf8').match(/TERMS_VERSION = '([^']+)'/);
  if (!m) throw new Error('TERMS_VERSION not found in apps/web/src/constants/legal.ts');
  return m[1];
}

/**
 * --demo3 (T1502): La Placita's extra staff in Core, after the seed and before the event backfill (which then emits
 * core.membership.activated and core.user.phone_verified for them). Same columns as apps/web/prisma/seed.ts; one
 * transaction; existing rows are left as they are.
 */
async function seedDemo3Core() {
  const rows = demo3CoreRows();
  const terms = termsVersion();
  const c = new Client({ connectionString: `${PG}/${DB}` });
  await c.connect();
  try {
    await c.query('BEGIN');
    for (const { user, membership, grant } of rows) {
      await c.query(
        `INSERT INTO core."user" (id, name, email, "emailVerified", "createdAt", "updatedAt", "phoneNumber", "phoneNumberVerified", "isPlatformAdmin", "termsVersion", "termsAcceptedAt")
         VALUES ($1, $2, $3, false, now(), now(), $4, true, false, $5, now()) ON CONFLICT DO NOTHING`,
        [user.id, user.name, user.email, user.phoneNumber, terms],
      );
      await c.query(
        `INSERT INTO core.membership (id, user_id, restaurant_id, role, status, engagement, hired_at, created_at, version)
         VALUES ($1, $2, $3, $4, $5, $6, now(), now(), 1) ON CONFLICT DO NOTHING`,
        [membership.id, membership.userId, membership.restaurantId, membership.role, membership.status, membership.engagement],
      );
      await c.query(
        `INSERT INTO core.contact_grant (id, restaurant_id, worker_user_id, reason, source_id, created_at)
         VALUES ($1, $2, $3, $4, $5, now()) ON CONFLICT DO NOTHING`,
        [grant.id, grant.restaurantId, grant.workerUserId, grant.reason, grant.sourceId],
      );
    }
    await c.query('COMMIT');
    console.log(`demo3     ${rows.length} staff added to La Placita (users, memberships, HIRE grants)`);
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
}

/**
 * The demo's images and cuisines (T1704), after the seed and before the event backfill, so the events carry them:
 * - restaurant images (PLACE x2, MENU) and cuisines for La Placita, and for Café Mallorca when it exists (it is created
 *   during the demo, so after --reset it is usually absent);
 * - gallery photos (2 each) and a generated photo where there is no real face, for each demo worker, as stored_image rows;
 * - worker cuisines and gallery URLs on marketplace.worker_profile, for the profiles that exist. Marketplace creates a
 *   profile only when a worker saves one (workers.mjs does that, and saves these fields too), so on a fresh database
 *   the worker side waits for workers.mjs.
 */
async function seedDemoProfiles() {
  const c = new Client({ connectionString: `${PG}/${DB}` });
  await c.connect();
  try {
    const restaurants = [];
    for (const name of Object.keys(RESTAURANT_CUISINES)) {
      const row = (await c.query('SELECT id FROM core.restaurant WHERE name = $1 ORDER BY created_at LIMIT 1', [name])).rows[0];
      if (!row) {
        console.log(`images    ${name}: not in the database yet, skipped`);
        continue;
      }
      const owner = (
        await c.query(`SELECT user_id FROM core.membership WHERE restaurant_id = $1 AND role = 'OWNER' AND status = 'ACTIVE' ORDER BY created_at LIMIT 1`, [row.id])
      ).rows[0];
      if (!owner) {
        console.log(`images    ${name}: no active owner, skipped`);
        continue;
      }
      restaurants.push({ name, id: row.id, ownerId: owner.user_id });
    }
    const workers = DEMO_WORKERS.map((w) => ({ ...w, hasFace: hasFaceFile(w.n) }));
    const images = await renderImages(planImages({ restaurants, workers }), { write: true });
    console.log(`images    ${images.length} placeholder files written to .demo/blobs/`);

    await c.query('BEGIN');
    for (const img of images) {
      await c.query(
        'INSERT INTO core.stored_image (id, kind, subject_id, uploaded_by, created_at) VALUES ($1, $2, $3, $4, now()) ON CONFLICT (id) DO NOTHING',
        [img.id, img.kind, img.subjectId, img.uploadedBy],
      );
    }
    for (const r of restaurants) {
      const mine = images.filter((img) => img.subjectId === r.id);
      const placePhotoUrls = mine.filter((img) => img.kind === 'PLACE').map((img) => img.url);
      const menuUrl = mine.find((img) => img.kind === 'MENU')?.url ?? null;
      await c.query('UPDATE core.restaurant SET cuisine_types = $2, place_photo_urls = $3, menu_url = $4, version = version + 1, updated_at = now() WHERE id = $1', [
        r.id,
        RESTAURANT_CUISINES[r.name],
        placePhotoUrls,
        menuUrl,
      ]);
      console.log(`restaurant ${r.name}: cuisines ${cuisineList(RESTAURANT_CUISINES[r.name])}, ${placePhotoUrls.length} place photos, menu photo`);
    }
    for (const w of workers) {
      const mine = images.filter((img) => img.subjectId === w.userId);
      const photo = mine.find((img) => img.kind === 'PHOTO')?.url ?? null;
      const gallery = mine.filter((img) => img.kind === 'GALLERY').map((img) => img.url);
      const updated = await c.query(
        'UPDATE marketplace.worker_profile SET cuisine_types = $2, gallery_urls = $3, photo_url = COALESCE(photo_url, $4), updated_at = now() WHERE user_id = $1 RETURNING user_id',
        [w.userId, WORKER_CUISINES[w.n], gallery, photo],
      );
      if (updated.rowCount === 0) console.log(`worker ${w.n}: no marketplace profile yet (workers.mjs saves cuisines and photos with it)`);
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
}

async function main() {
  assertLocalDemoServer(PG);
  if (dryRun) return dryRunPlan();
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
  if (demo3) await seedDemo3Core();
  await seedDemoProfiles();
  run('pnpm exec tsx prisma/demo-backfill.ts', join(root, 'apps/web'), envFor('web', s));
  const StripeSdk = reqFrom('apps/payments')('stripe');
  await topUpTestBalance(stripeKeys(), { makeStripe: (key) => new (StripeSdk.default ?? StripeSdk)(key) });
  console.log('\nSetup done. Next: node scripts/demo/run.mjs');
  if (demo3) console.log('DEMO3: with the apps up, node scripts/demo/workers.mjs, then node scripts/demo/demo3.mjs (DEMO3.md §1)');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  });
}
