// Local demo, step 2 of 2: `node scripts/demo/run.mjs` (after setup.mjs). Ctrl+C stops everything.
// Starts: a local QStash relay (signs deliveries like QStash, so every service verifies them with its real code),
// the six apps (`next dev`), and a scheduler that calls the same jobs as Vercel Schedules (outbox drains, delivery
// sends, expiries). Logs: .demo/logs/<name>.log. Phone sign-in codes appear in .demo/logs/web.log.
import { spawn, execSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { APPS, RELAY_PORT, envFor } from './setup.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const demoDir = join(root, '.demo');
const logDir = join(demoDir, 'logs');
if (!existsSync(join(demoDir, 'secrets.json'))) {
  console.error('Run node scripts/demo/setup.mjs first.');
  process.exit(1);
}
mkdirSync(logDir, { recursive: true });
const s = JSON.parse(readFileSync(join(demoDir, 'secrets.json'), 'utf8'));
const jose = await import(pathToFileURL(createRequire(join(root, 'packages/service-auth/package.json')).resolve('jose')).href);
const { JOBS } = await import(new URL('../../packages/deploy-config/src/schedules.ts', import.meta.url).href);

const log = (name) => createWriteStream(join(logDir, `${name}.log`), { flags: 'a' });
const relayLog = log('relay');
const stamp = () => new Date().toISOString().slice(11, 19);

// ---- QStash relay -------------------------------------------------------------------------------------------
const key = new TextEncoder().encode(s.qstashCurrent);
async function deliver(dest, body, attempt = 1) {
  const now = Math.floor(Date.now() / 1000);
  const signature = await new jose.SignJWT({ body: createHash('sha256').update(body).digest('base64url') })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer('Upstash')
    .setSubject(dest)
    .setIssuedAt(now)
    .setNotBefore(now)
    .setExpirationTime(now + 300)
    .setJti(randomUUID())
    .sign(key);
  let status = 0;
  try {
    const res = await fetch(dest, { method: 'POST', headers: { 'content-type': 'application/json', 'upstash-signature': signature }, body });
    status = res.status;
  } catch {
    status = 0;
  }
  const type = JSON.parse(body).type;
  relayLog.write(`${stamp()} ${type} -> ${dest} ${status || 'unreachable'} (attempt ${attempt})\n`);
  if ((status === 0 || status >= 500) && attempt < 6) setTimeout(() => deliver(dest, body, attempt + 1), 2000 * attempt);
}
createServer((req, res) => {
  const m = req.url?.match(/^\/v2\/publish\/(.+)$/);
  if (req.method !== 'POST' || !m) {
    res.writeHead(404).end();
    return;
  }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    void deliver(decodeURIComponent(m[1]), Buffer.concat(chunks).toString('utf8'));
    res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ messageId: randomUUID() }));
  });
}).listen(RELAY_PORT, () => console.log(`relay      http://localhost:${RELAY_PORT}`));

// ---- Apps ---------------------------------------------------------------------------------------------------
const children = [];
for (const [app, { port }] of Object.entries(APPS)) {
  const out = log(app);
  const child = spawn('pnpm', ['exec', 'next', 'dev', '-p', String(port)], {
    cwd: join(root, 'apps', app),
    env: { ...process.env, ...envFor(app, s) },
    shell: true,
  });
  child.stdout.pipe(out);
  child.stderr.pipe(out);
  children.push(child);
  console.log(`${app.padEnd(13)} http://localhost:${port}`);
}

async function up(port, path) {
  try {
    return (await fetch(`http://localhost:${port}${path}`)).status < 500;
  } catch {
    return false;
  }
}
console.log('\nwaiting for the apps to compile...');
for (const [app, { port }] of Object.entries(APPS)) {
  const path = app === 'web' ? '/' : '/api/health';
  for (let i = 0; i < 180 && !(await up(port, path)); i++) await new Promise((r) => setTimeout(r, 1000));
  console.log(`  ${app} ${(await up(port, path)) ? 'ready' : 'NOT READY (see .demo/logs/' + app + '.log)'}`);
}

// ---- Scheduler (same jobs as Vercel Schedules) ----------------------------------------------------------------
const schedLog = log('scheduler');
let tick = 0;
setInterval(async () => {
  tick++;
  for (const [app, jobs] of Object.entries(JOBS)) {
    for (const [name, job] of Object.entries(jobs)) {
      if (job.when !== 'frequent' && tick % 12 !== 0) continue; // frequent: every 5 s; others: every minute
      try {
        const r = await fetch(`http://localhost:${APPS[app].port}${job.path}`, { headers: { authorization: `Bearer ${s.cron}` } });
        if (r.status !== 200) schedLog.write(`${stamp()} ${app}/${name} ${r.status}\n`);
      } catch {
        schedLog.write(`${stamp()} ${app}/${name} unreachable\n`);
      }
    }
  }
}, 5000);
console.log('\nDemo running: open http://localhost:3000  (Ctrl+C to stop)');

function stop() {
  for (const c of children) {
    try {
      if (process.platform === 'win32') execSync(`taskkill /pid ${c.pid} /T /F`, { stdio: 'ignore' });
      else c.kill('SIGTERM');
    } catch {
      /* already gone */
    }
  }
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
