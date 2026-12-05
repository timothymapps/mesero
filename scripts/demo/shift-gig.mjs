// Demo helper (T1305): move one demo gig earlier (or later) in time, so time-based steps (Marcar como trabajado,
// Pago automático) can be shown without waiting for the clock. Usage (see DEMO.md §1):
//   node scripts/demo/shift-gig.mjs --minutes -60                 earliest upcoming gig
//   node scripts/demo/shift-gig.mjs --minutes -60 --shift <id>    that gig (a workforce.shift id)
//   node scripts/demo/shift-gig.mjs --minutes -60 --from 16:00    the gig starting at 16:00 Puerto Rico time today
//   add --dry-run to print what would move and roll back.
// One transaction moves the same interval on: workforce.shift (start_at, end_at), marketplace.posting (the posting
// whose shift_id is the gig) and calendar.occupancy_block (kind SHIFT, source_id = the gig's shift id: the booked
// worker's block). No events are emitted; the demo's read models are only as fresh as the direct update.
// Refuses any database that is not `mesero_demo` on localhost or 127.0.0.1. Reads the same DEMO_PG as setup.mjs.
// Times are printed in America/Puerto_Rico (UTC-4 all year, no DST). Git Bash `date` has no such zone.
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEMO_DB = 'mesero_demo';
const PR_ZONE = 'America/Puerto_Rico';
const PR_OFFSET = '-04:00'; // Puerto Rico does not observe DST
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Parses argv (without node and the script path). Returns { minutes, shiftId?, from?: 'HH:MM', dryRun }.
 * Throws a message for a bad or missing value, an unknown flag, or --shift together with --from.
 */
export function parseArgs(argv) {
  const out = { minutes: undefined, shiftId: undefined, from: undefined, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      out.dryRun = true;
      continue;
    }
    if (!['--minutes', '--shift', '--from'].includes(arg)) throw new Error(`unknown argument: ${arg}`);
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) throw new Error(`${arg} needs a value`);
    if (arg === '--minutes') {
      if (!/^-?\d+$/.test(value)) throw new Error('--minutes must be a whole number of minutes, e.g. -60');
      out.minutes = Number(value);
    } else if (arg === '--shift') {
      if (!UUID.test(value)) throw new Error('--shift must be a shift id (uuid)');
      out.shiftId = value;
    } else {
      if (!HHMM.test(value)) throw new Error('--from must be HH:MM (24-hour, Puerto Rico time), e.g. 16:00');
      out.from = value;
    }
  }
  if (out.minutes === undefined) throw new Error('--minutes is required, e.g. --minutes -60');
  if (out.minutes === 0) throw new Error('--minutes must not be 0');
  if (Math.abs(out.minutes) > 7 * 24 * 60) throw new Error('--minutes must be within one week');
  if (out.shiftId && out.from) throw new Error('use --shift or --from, not both');
  return out;
}

/**
 * The target guard. `url` is the full connection string the script would use. Accepts only postgres(ql)://, host
 * localhost or 127.0.0.1, database `mesero_demo`, and no `host` override in the query. Throws otherwise; never echoes
 * the URL (it can hold a password).
 */
export function assertDemoTarget(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new Error('refusing to run: the demo database URL is not a valid URL');
  }
  if (!['postgres:', 'postgresql:'].includes(u.protocol)) throw new Error('refusing to run: not a postgres URL');
  if (!['localhost', '127.0.0.1'].includes(u.hostname)) throw new Error('refusing to run: the database is not on localhost');
  if (u.pathname !== `/${DEMO_DB}`) throw new Error(`refusing to run: the database must be named ${DEMO_DB}`);
  if (u.searchParams.has('host')) throw new Error('refusing to run: host override in the connection string');
  return DEMO_DB;
}

/** The Puerto Rico calendar date (YYYY-MM-DD) of an instant. */
export function prDate(now) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: PR_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** The instant for a Puerto Rico wall-clock time on a Puerto Rico calendar date. */
export function prInstant(ymd, hhmm) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) throw new Error('prInstant: date must be YYYY-MM-DD');
  if (!HHMM.test(hhmm)) throw new Error('prInstant: time must be HH:MM');
  return new Date(`${ymd}T${hhmm}:00${PR_OFFSET}`);
}

/** Formats an instant as "YYYY-MM-DD HH:mm" in Puerto Rico time. */
export function formatPR(date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: PR_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

/**
 * The statement that finds the gig to move. `selector` is { kind: 'next', now } (earliest GIG starting after now),
 * { kind: 'shift', id } or { kind: 'at', ymd, hhmm } (the GIG starting at that Puerto Rico minute). Parameterized.
 */
export function buildPickSql(selector) {
  const base = 'SELECT id, start_at, end_at FROM workforce.shift WHERE source = $1';
  const order = ' ORDER BY start_at, id LIMIT 1 FOR UPDATE';
  if (selector.kind === 'shift') {
    return { text: `${base} AND id = $2${order}`, values: ['GIG', selector.id] };
  }
  if (selector.kind === 'at') {
    const from = prInstant(selector.ymd, selector.hhmm);
    const to = new Date(from.getTime() + 60_000);
    return { text: `${base} AND start_at >= $2 AND start_at < $3${order}`, values: ['GIG', from, to] };
  }
  if (selector.kind === 'next') {
    return { text: `${base} AND start_at > $2${order}`, values: ['GIG', selector.now] };
  }
  throw new Error('buildPickSql: unknown selector');
}

/** Shifts the shift row's start and end by `minutes`. */
export function buildShiftMoveSql(shiftId, minutes) {
  return {
    text: `UPDATE workforce.shift SET start_at = start_at + ($2::int * interval '1 minute'), end_at = end_at + ($2::int * interval '1 minute') WHERE id = $1 RETURNING id, start_at, end_at`,
    values: [shiftId, minutes],
  };
}

/** Shifts the posting (one per gig: posting.shift_id is unique) by `minutes`. */
export function buildPostingMoveSql(shiftId, minutes) {
  return {
    text: `UPDATE marketplace.posting SET start_at = start_at + ($2::int * interval '1 minute'), end_at = end_at + ($2::int * interval '1 minute') WHERE shift_id = $1 RETURNING id, start_at, end_at`,
    values: [shiftId, minutes],
  };
}

/** Shifts the booked worker's SHIFT block(s) for the gig by `minutes`. RESERVED blocks are left alone. */
export function buildBlockMoveSql(shiftId, minutes) {
  return {
    text: `UPDATE calendar.occupancy_block SET start_at = start_at + ($2::int * interval '1 minute'), end_at = end_at + ($2::int * interval '1 minute') WHERE kind = 'SHIFT' AND source_id = $1 RETURNING id, start_at, end_at`,
    values: [shiftId, minutes],
  };
}

/** Every statement for one move, in order, for one shift id. */
export function buildMoveStatements(shiftId, minutes) {
  return [
    { table: 'workforce.shift', ...buildShiftMoveSql(shiftId, minutes) },
    { table: 'marketplace.posting', ...buildPostingMoveSql(shiftId, minutes) },
    { table: 'calendar.occupancy_block', ...buildBlockMoveSql(shiftId, minutes) },
  ];
}

function demoUrl() {
  const base = process.env.DEMO_PG ?? 'postgresql://postgres@localhost:54329';
  return `${base}/${DEMO_DB}`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const url = demoUrl();
  assertDemoTarget(url);

  const reqFrom = createRequire(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'web', 'package.json'));
  const { Client } = reqFrom('pg');
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('BEGIN');
    const now = new Date();
    const selector = args.shiftId
      ? { kind: 'shift', id: args.shiftId }
      : args.from
        ? { kind: 'at', ymd: prDate(now), hhmm: args.from }
        : { kind: 'next', now };
    const pick = await client.query(buildPickSql(selector));
    if (pick.rowCount === 0) throw new Error('no matching GIG shift found; nothing moved');
    const gig = pick.rows[0];
    console.log(`gig shift ${gig.id}: ${formatPR(gig.start_at)} to ${formatPR(gig.end_at)} (PR time)`);

    for (const stmt of buildMoveStatements(gig.id, args.minutes)) {
      const res = await client.query(stmt.text, stmt.values);
      for (const row of res.rows) {
        console.log(`  ${stmt.table} ${row.id}: ${formatPR(row.start_at)} to ${formatPR(row.end_at)}`);
      }
      if (res.rowCount === 0) console.log(`  ${stmt.table}: no row for this gig`);
    }

    if (args.dryRun) {
      await client.query('ROLLBACK');
      console.log(`dry run: rolled back (${args.minutes} minutes)`);
    } else {
      await client.query('COMMIT');
      console.log(`moved by ${args.minutes} minutes`);
    }
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await client.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  });
}
