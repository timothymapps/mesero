// Local demo 3 (T1502), step 2 of 2: `node scripts/demo/demo3.mjs` with the apps running (DEMO3.md §1).
// Step 1 is `node scripts/demo/setup.mjs --demo3`: it adds La Placita's extra staff to Core (users, ACTIVE memberships,
// HIRE grants) before the event backfill, so Workforce gets their staff rows once run.mjs is up.
// This script writes the rest through the same service APIs the apps use, because these rows only make sense with
// their side effects (a staffed shift reserves the person's time in Calendar; a shared availability reaches
// Marketplace through calendar.availability.updated):
//   1. waits until Workforce lists La Placita's 8 staff (the backfilled core.membership.activated events);
//   2. La Placita's positions (Mesero/a, Bartender, Cocinero/a, Ayudante de mesa, Anfitrión/a) when missing;
//   3. each staff member's weekly availability, shared with La Placita (weekly rules: the same every week);
//   4. Héctor's worker profile (he applies to a gig in DEMO3 §2 H);
//   5. Héctor's gig at El Fogón this Saturday: the two calls Marketplace makes when a gig is booked (create the GIG
//      shift, then book it, as issuer `marketplace`), so Calendar holds his time. No marketplace posting or match is
//      created (that path needs Stripe payouts): the gig is for the overlap only; don't complete or pay it;
//   6. last week's shifts at La Placita (32, all staffed), then "Publicar semana" for last week.
// Weeks are Puerto Rico weeks (Monday first) of the day this runs: run it on the recording day, after
// `setup.mjs --reset --demo3`, `run.mjs` and `workers.mjs` (workers.mjs overwrites Ana's and José's availability, so
// this one must come after it). Idempotent: fixed Idempotency-Keys, PUTs. `--dry-run` prints the plan and calls nothing.
// The plan itself is pure (exported for setup.mjs --demo3 --dry-run and the acceptance tests): no files, no network.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { uploadId } from './profiles.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The seeded id pattern (apps/web/prisma/seed.ts). */
export const seedId = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** The fake demo phone pattern of the seed (+1 787-555-xxxx). New DEMO3 staff use the fictional 555-01xx range. */
export const demoPhone = (n) => `+1787555${String(n).padStart(4, '0')}`;

export const LA_PLACITA = { id: seedId(100), name: 'La Placita', ownerId: seedId(2) }; // owner Carmen Ortiz
export const EL_FOGON = { id: seedId(101), name: 'El Fogón', ownerId: seedId(3) }; // owner Luis Rivera
export const TZ = 'America/Puerto_Rico';
const PR_OFFSET = '-04:00'; // Puerto Rico has no DST

/** The position names Workforce stores for the common codes (POSITION_LABELS in @mesero/contracts). */
export const POSITIONS = {
  SERVER: 'Mesero/a',
  BARTENDER: 'Bartender',
  COOK: 'Cocinero/a',
  BUSSER: 'Ayudante de mesa',
  HOST: 'Anfitrión/a',
};

const H = (h, m = 0) => h * 60 + m;

/**
 * La Placita's 8 staff. `n` is the seeded user number (id and phone); `existing` ones come from the seed (Ana, José:
 * already ACTIVE at La Placita), the rest are added by setup --demo3. `availability`: weekly windows, weekday 0 = Monday
 * .. 6 = Sunday (Calendar's convention), minutes from local midnight. Monday the restaurant is closed.
 */
export const STAFF = [
  { key: 'ana', n: 10, name: 'Ana Rodríguez', existing: true, positions: ['SERVER', 'BARTENDER'], availability: [{ days: [1, 2, 3, 4, 5], start: H(16), end: H(24) }] },
  { key: 'jose', n: 11, name: 'José Martínez', existing: true, positions: ['COOK', 'BARTENDER'], availability: [{ days: [1, 2, 3, 4, 5, 6], start: H(10), end: H(24) }] },
  { key: 'valeria', n: 130, name: 'Valeria Cruz', positions: ['SERVER'], availability: [{ days: [2, 3, 4, 5, 6], start: H(10), end: H(24) }], dayOff: 1 },
  { key: 'ramon', n: 131, name: 'Ramón Báez', positions: ['SERVER'], availability: [{ days: [1, 2, 3, 4, 5, 6], start: H(10), end: H(24) }] },
  { key: 'hector', n: 132, name: 'Héctor Rosado', positions: ['BARTENDER'], availability: [{ days: [1, 2, 3, 4, 5, 6], start: H(16), end: H(24) }] },
  { key: 'yesenia', n: 133, name: 'Yesenia Figueroa', positions: ['COOK'], availability: [{ days: [1, 2, 3, 4, 5, 6], start: H(9), end: H(17) }] },
  { key: 'andres', n: 134, name: 'Andrés Medina', positions: ['BUSSER'], availability: [{ days: [3, 4, 5, 6], start: H(16), end: H(24) }] },
  { key: 'camila', n: 135, name: 'Camila Reyes', positions: ['HOST'], availability: [{ days: [4, 5, 6], start: H(10), end: H(24) }] },
];

/** Last week at La Placita: [weekday, start, end, position, staff key]. Valeria's Tuesday is the availability clash. */
export const LAST_WEEK = [
  [1, H(10), H(16), 'COOK', 'yesenia'],
  [1, H(11), H(16), 'SERVER', 'ramon'],
  [1, H(16), H(23), 'COOK', 'jose'],
  [1, H(17), H(23), 'SERVER', 'valeria'],
  [2, H(10), H(16), 'COOK', 'yesenia'],
  [2, H(11), H(16), 'SERVER', 'ramon'],
  [2, H(16), H(23), 'COOK', 'jose'],
  [2, H(17), H(23), 'SERVER', 'ana'],
  [3, H(10), H(16), 'COOK', 'yesenia'],
  [3, H(11), H(16), 'SERVER', 'ramon'],
  [3, H(16), H(23), 'COOK', 'jose'],
  [3, H(17), H(23), 'SERVER', 'ana'],
  [3, H(17), H(23), 'BARTENDER', 'hector'],
  [3, H(17), H(23), 'BUSSER', 'andres'],
  [4, H(10), H(16), 'COOK', 'yesenia'],
  [4, H(11), H(16), 'SERVER', 'ramon'],
  [4, H(16), H(23), 'COOK', 'jose'],
  [4, H(17), H(23), 'SERVER', 'ana'],
  [4, H(17), H(23), 'SERVER', 'valeria'],
  [4, H(17), H(23), 'BARTENDER', 'hector'],
  [4, H(17), H(23), 'BUSSER', 'andres'],
  [4, H(17), H(23), 'HOST', 'camila'],
  [5, H(10), H(16), 'COOK', 'yesenia'],
  [5, H(11), H(16), 'SERVER', 'valeria'],
  [5, H(16), H(23), 'COOK', 'jose'],
  [5, H(17), H(23), 'SERVER', 'ramon'],
  [5, H(17), H(23), 'BARTENDER', 'hector'],
  [5, H(17), H(23), 'BUSSER', 'andres'],
  [5, H(17), H(23), 'HOST', 'camila'],
  [6, H(10), H(16), 'COOK', 'yesenia'],
  [6, H(11), H(16), 'SERVER', 'valeria'],
  [6, H(11), H(16), 'HOST', 'camila'],
];

/** Héctor's gig at El Fogón, in the CURRENT week: Saturday 6–11 PM, overlapping his copied Saturday 5–11 PM bar shift. */
export const GIG_ELSEWHERE = { staffKey: 'hector', restaurant: EL_FOGON, weekday: 5, start: H(18), end: H(23), position: 'BARTENDER', hourlyRateCents: 1700, displayName: 'Héctor R.' };

/** Héctor's worker profile (PUT /profile/me), so he can apply to the gig in DEMO3 §2 H. No photo. */
export const HECTOR_PROFILE = {
  firstName: 'Héctor',
  lastInitial: 'R',
  bio: 'Bartender en La Placita. Coge gigs de barra y de ayudante los fines de semana.',
  photoUrl: null,
  positions: ['BARTENDER', 'BUSSER'],
  cuisineTypes: ['BAR', 'CRIOLLA'],
  townCodes: ['SAN_JUAN', 'PONCE'],
  preferredDays: [4, 5],
  preferredBands: ['DINNER', 'LATE'],
  maxHoursPerWeek: 40,
  minHourlyCents: null,
  minShiftMinutes: null,
  maxShiftMinutes: null,
  discoverable: true,
};

export const DAY_SHORT = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];

// ── Puerto Rico calendar helpers (pure) ──────────────────────────────────────────────────────────────

/** The Puerto Rico calendar date (YYYY-MM-DD) of an instant. */
export function prDate(now) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Monday of the week of a YYYY-MM-DD date (as the board's mondayOf). */
export function mondayOf(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDays(ymd, -((dow + 6) % 7));
}

/** The instant `minute` minutes after Puerto Rico midnight of `ymd` (1440 = the next midnight). */
export function prInstant(ymd, minute) {
  return new Date(Date.parse(`${ymd}T00:00:00${PR_OFFSET}`) + minute * 60_000);
}

const clock = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const money = (cents) => `$${(cents / 100).toFixed(2)}`;

/** Calendar's weekly rules for one staff member (PUT /availability/me). */
export function availabilityRules(staff) {
  return staff.availability.flatMap((w) => w.days.map((weekday) => ({ kind: 'WEEKLY', weekday, startMinute: w.start, endMinute: w.end, timezone: TZ })));
}

/** True when the staff member's availability covers [start, end) on that weekday. */
export function availableFor(staff, weekday, start, end) {
  return staff.availability.some((w) => w.days.includes(weekday) && w.start <= start && end <= w.end);
}

/** Stable UUID-shaped Idempotency-Key for one write of this script. */
export const keyFor = (label) => uploadId(`demo3:${label}`);

/** The users, memberships and grants setup --demo3 inserts into Core (new staff only; Ana and José exist). */
export function coreRows() {
  return STAFF.filter((s) => !s.existing).map((s) => ({
    user: { id: seedId(s.n), name: s.name, phoneNumber: demoPhone(s.n), email: `${demoPhone(s.n).slice(1)}@phone.mesero.invalid` },
    membership: { id: seedId(3000 + s.n), userId: seedId(s.n), restaurantId: LA_PLACITA.id, role: 'STAFF', status: 'ACTIVE', engagement: 'PERMANENT' },
    grant: { id: seedId(4000 + s.n), restaurantId: LA_PLACITA.id, workerUserId: seedId(s.n), reason: 'HIRE', sourceId: seedId(3000 + s.n) },
  }));
}

/**
 * Everything this script writes, for the week of `now` (Puerto Rico): last week's shifts with their instants, the gig,
 * and what "Copiar semana anterior" will meet in the current week (the overlap and the availability clash).
 */
export function planDemo3(now = new Date()) {
  const currentWeekStart = mondayOf(prDate(now));
  const lastWeekStart = addDays(currentWeekStart, -7);
  const byKey = Object.fromEntries(STAFF.map((s) => [s.key, s]));
  const shifts = LAST_WEEK.map(([weekday, start, end, position, staffKey], i) => {
    const date = addDays(lastWeekStart, weekday);
    return {
      i,
      weekday,
      date,
      start,
      end,
      position,
      staffKey,
      startAt: prInstant(date, start).toISOString(),
      endAt: prInstant(date, end).toISOString(),
      outsideAvailability: !availableFor(byKey[staffKey], weekday, start, end),
    };
  });
  const gigDate = addDays(currentWeekStart, GIG_ELSEWHERE.weekday);
  const gig = {
    ...GIG_ELSEWHERE,
    date: gigDate,
    startAt: prInstant(gigDate, GIG_ELSEWHERE.start).toISOString(),
    endAt: prInstant(gigDate, GIG_ELSEWHERE.end).toISOString(),
  };
  // "Copiar semana anterior" skips a shift whose copy would fall on a day already past (T1504), so the plan counts the
  // copies the app will make. The copies (same times, seven days later) that overlap the gig become open shifts.
  const today = prDate(now);
  const copied = shifts.filter((s) => addDays(s.date, 7) >= today);
  const overlaps = copied.filter((s) => s.staffKey === gig.staffKey && s.weekday === gig.weekday && s.start < gig.end && gig.start < s.end);
  return {
    currentWeekStart,
    lastWeekStart,
    staff: STAFF,
    shifts,
    gig,
    overlaps,
    copied: copied.length,
    skippedPast: shifts.length - copied.length,
    clashes: shifts.filter((s) => s.outsideAvailability),
    publish: { from: prInstant(lastWeekStart, 0).toISOString(), to: prInstant(currentWeekStart, 0).toISOString() },
  };
}

function windowsText(staff) {
  return staff.availability
    .map((w) => {
      const days = w.days.length > 1 && w.days.every((d, i) => i === 0 || d === w.days[i - 1] + 1) ? `${DAY_SHORT[w.days[0]]}–${DAY_SHORT[w.days.at(-1)]}` : w.days.map((d) => DAY_SHORT[d]).join(', ');
      return `${days} ${clock(w.start)}–${clock(w.end)}`;
    })
    .join('; ');
}

/** The plan as printable lines (setup --demo3 --dry-run and demo3.mjs --dry-run). Names, roles and times only: no phones. */
export function describePlan(plan) {
  const name = Object.fromEntries(STAFF.map((s) => [s.key, s.name]));
  const out = [];
  out.push(`staff at La Placita (${plan.staff.length}):`);
  for (const s of plan.staff) {
    const where = s.existing ? 'seed (already ACTIVE)' : 'added by setup --demo3';
    out.push(`  ${s.name.padEnd(17)} ${s.positions.map((p) => POSITIONS[p]).join(', ').padEnd(22)} ${where}`);
  }
  out.push(`\nwritten by scripts/demo/demo3.mjs (apps running, through the service APIs):`);
  out.push(`  positions (workforce, when missing): ${Object.values(POSITIONS).join(', ')}`);
  out.push(`  availability (calendar, weekly rules shared with La Placita: the same for the current and the next week):`);
  for (const s of plan.staff) {
    const off = s.dayOff !== undefined ? `  (day off: ${DAY_SHORT[s.dayOff]})` : '';
    out.push(`    ${s.name.padEnd(17)} ${windowsText(s)}${off}`);
  }
  out.push(`  worker profile (marketplace): Héctor R. (${HECTOR_PROFILE.positions.map((p) => POSITIONS[p]).join(', ')})`);
  out.push(`  last week's shifts (workforce, week of ${plan.lastWeekStart}; ${plan.shifts.length} shifts, all staffed, then published):`);
  for (const s of plan.shifts) {
    const flag = s.outsideAvailability ? '  <- outside availability' : '';
    out.push(`    ${DAY_SHORT[s.weekday]} ${s.date}  ${clock(s.start)}–${clock(s.end)}  ${POSITIONS[s.position].padEnd(18)} ${name[s.staffKey]}${flag}`);
  }
  const g = plan.gig;
  out.push(`  gig elsewhere (El Fogón, booked: workforce GIG shift + calendar block, no marketplace posting):`);
  out.push(`    ${name[g.staffKey]}  ${POSITIONS[g.position]}  ${DAY_SHORT[g.weekday]} ${g.date} ${clock(g.start)}–${clock(g.end)}  ${money(g.hourlyRateCents)}/h`);
  for (const o of plan.overlaps) {
    out.push(`    overlaps his La Placita ${POSITIONS[o.position]} shift ${DAY_SHORT[o.weekday]} ${clock(o.start)}–${clock(o.end)} once copied to ${addDays(o.date, 7)}`);
  }
  out.push(`\nexpected on "Copiar semana anterior" (week of ${plan.currentWeekStart}): Creados ${plan.copied - plan.overlaps.length} · Abiertos por ocupación ${plan.overlaps.length} · Omitidos por ser días que ya pasaron ${plan.skippedPast} · No se pudieron copiar 0`);
  for (const c of plan.clashes) {
    out.push(`availability clash (Horario marks it "Fuera de su disponibilidad", T1600): ${name[c.staffKey]}, ${DAY_SHORT[c.weekday]} ${clock(c.start)}–${clock(c.end)}`);
  }
  out.push(`dates are for a run now; demo3.mjs computes them on the day it runs.`);
  return out;
}

// ── apps-up run ──────────────────────────────────────────────────────────────────────────────────────

const PORT = { workforce: 3002, calendar: 3003, marketplace: 3004 };
const OWNER_SCOPES = ['shifts:read', 'shifts:write', 'staff:read'];

async function main() {
  const plan = planDemo3(new Date());
  if (process.argv.includes('--dry-run')) {
    console.log('dry run: no service is called');
    for (const line of describePlan(plan)) console.log(line);
    return;
  }
  let s;
  try {
    s = JSON.parse(readFileSync(join(root, '.demo/secrets.json'), 'utf8'));
  } catch {
    throw new Error('no .demo/secrets.json: run `node scripts/demo/setup.mjs --reset --demo3` first');
  }
  const { signServiceToken } = await import(pathToFileURL(join(root, 'packages/service-auth/src/token.ts')).href);

  /** One service call; `as` is { iss, sub, tenant?, scope }. Returns the parsed body (null for 204). */
  async function call(service, as, method, path, body, key) {
    const token = await signServiceToken({ privateKeyPem: s.keys[as.iss].priv, iss: as.iss, aud: service, sub: as.sub, ...(as.tenant ? { tenant: as.tenant } : {}), scope: as.scope, ttlSeconds: 60 });
    const res = await fetch(`http://localhost:${PORT[service]}/api/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(key ? { 'idempotency-key': key } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (res.status >= 300) {
      const err = new Error(`${service} ${method} ${path.split('?')[0]} -> ${res.status} ${text.slice(0, 200)}`);
      err.status = res.status;
      throw err;
    }
    return text ? JSON.parse(text) : null;
  }
  const carmen = { iss: 'web', sub: LA_PLACITA.ownerId, tenant: LA_PLACITA.id, scope: OWNER_SCOPES };
  const worker = (userId) => ({ iss: 'web', sub: userId, scope: ['availability:write', 'profile:write'] });
  // Marketplace books gigs as itself (issuer marketplace, acting for the restaurant's owner), as workforce-http.ts does.
  const asMarketplace = (scope) => ({ iss: 'marketplace', sub: EL_FOGON.ownerId, tenant: EL_FOGON.id, scope });

  // 1. staff rows in Workforce (from the backfilled core.membership.activated events).
  const wanted = new Map(STAFF.map((st) => [seedId(st.n), st]));
  const staffIdOf = new Map();
  const deadline = Date.now() + 90_000;
  for (;;) {
    const list = await call('workforce', carmen, 'GET', `/staff?restaurantId=${LA_PLACITA.id}&status=ACTIVE`).catch((e) => {
      if (e.cause?.code === 'ECONNREFUSED' || /fetch failed/.test(String(e.message))) throw new Error('workforce is not reachable: start the apps with `node scripts/demo/run.mjs`');
      throw e;
    });
    for (const item of list.items) if (wanted.has(item.userId)) staffIdOf.set(item.userId, item.staffId);
    if (staffIdOf.size === wanted.size) break;
    if (Date.now() > deadline) {
      const missing = [...wanted.values()].filter((st) => !staffIdOf.has(seedId(st.n))).map((st) => st.name);
      throw new Error(`Workforce does not list ${missing.join(', ')} yet. Was setup run with --demo3? Are run.mjs and its relay up?`);
    }
    await new Promise((r) => setTimeout(r, 2_000));
  }
  console.log(`staff     ${staffIdOf.size} at La Placita`);

  // 2. positions.
  const positionsOf = async (as, restaurantId) => (await call('workforce', as, 'GET', `/positions?restaurantId=${restaurantId}`)).items;
  const ensurePosition = async (as, restaurantId, code) => {
    const find = async () => (await positionsOf(as, restaurantId)).find((p) => p.code === code && p.name === POSITIONS[code]) ?? (await positionsOf(as, restaurantId)).find((p) => p.code === code);
    const found = await find();
    if (found) return found.id;
    try {
      return (await call('workforce', as, 'POST', '/positions', { restaurantId, code, name: POSITIONS[code] })).id;
    } catch (e) {
      if (e.status === 409) return (await find()).id;
      throw e;
    }
  };
  const positionId = {};
  for (const code of Object.keys(POSITIONS)) positionId[code] = await ensurePosition(carmen, LA_PLACITA.id, code);
  console.log(`positions ${Object.values(POSITIONS).join(', ')}`);

  // 3. availability, shared with La Placita.
  for (const st of STAFF) {
    await call('calendar', worker(seedId(st.n)), 'PUT', '/availability/me', { rules: availabilityRules(st) });
    await call('calendar', worker(seedId(st.n)), 'PUT', `/availability/shares/${LA_PLACITA.id}`);
  }
  console.log(`available ${STAFF.length} people → La Placita (weekly rules)`);

  // 4. Héctor's profile.
  const hector = STAFF.find((st) => st.key === GIG_ELSEWHERE.staffKey);
  await call('marketplace', worker(seedId(hector.n)), 'PUT', '/profile/me', HECTOR_PROFILE);
  console.log('profile   Héctor R.');

  // 5. Héctor's gig at El Fogón (create the GIG shift, then book it), as Marketplace does on a confirmed match.
  const g = plan.gig;
  const fogonPosition = await ensurePosition(asMarketplace(['shifts:read', 'shifts:write']), EL_FOGON.id, g.position);
  const gigShift = await call(
    'workforce',
    asMarketplace(['shifts:read', 'shifts:write']),
    'POST',
    '/shifts',
    { restaurantId: EL_FOGON.id, positionId: fogonPosition, startAt: g.startAt, endAt: g.endAt, source: 'GIG', hourlyRateCents: g.hourlyRateCents },
    keyFor(`gig:${g.date}`),
  );
  try {
    await call('workforce', asMarketplace(['shifts:book']), 'POST', `/shifts/${gigShift.id}/book`, { userId: seedId(hector.n), displayName: g.displayName }, keyFor(`book:${g.date}`));
  } catch (e) {
    if (e.status === 409 && /OCCUPIED/.test(e.message)) throw new Error('Héctor is already busy at the gig time: start from `setup.mjs --reset --demo3`');
    throw e;
  }
  console.log(`gig       Héctor R. at El Fogón, ${g.date} ${clock(g.start)}–${clock(g.end)} (booked)`);

  // 6. last week's shifts, then publish them.
  let created = 0;
  for (const sh of plan.shifts) {
    const staffId = staffIdOf.get(seedId(STAFF.find((st) => st.key === sh.staffKey).n));
    await call('workforce', carmen, 'POST', '/shifts', { restaurantId: LA_PLACITA.id, positionId: positionId[sh.position], startAt: sh.startAt, endAt: sh.endAt, staffId }, keyFor(`shift:${plan.lastWeekStart}:${sh.i}`));
    created++;
  }
  const published = await call('workforce', carmen, 'POST', '/shifts/publish', { restaurantId: LA_PLACITA.id, ...plan.publish }, keyFor(`publish:${plan.lastWeekStart}`));
  console.log(`shifts    ${created} last week (${plan.lastWeekStart}), ${published.published.length} published now`);
  console.log(`\nDone. Horario: http://localhost:3000/schedule/${LA_PLACITA.id} (this week is empty; last week is published).`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  });
}
