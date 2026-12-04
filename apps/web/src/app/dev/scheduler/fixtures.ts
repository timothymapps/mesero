// Deterministic fixtures for /dev/scheduler (dev only). Same output on server and client, so no hydration drift.
// Week of 2026-11-30 (Monday) to 2026-12-06 (Sunday), Puerto Rico (UTC-4, no DST).
import type { PositionCode, PositionDto, ShiftDto, StaffDto } from '@mesero/contracts';

export const PLAYGROUND_TZ = 'America/Puerto_Rico';
export const PLAYGROUND_ANCHOR = '2026-12-03';
const WEEK_START = Date.UTC(2026, 10, 30);
const RESTAURANT_ID = 'rest-dev';
const PR_OFFSET_HOURS = 4;

const POSITION_CODES: PositionCode[] = ['SERVER', 'BUSSER', 'HOST', 'BARTENDER', 'COOK', 'DISHWASHER', 'MANAGER', 'OTHER'];
const FIRST_NAMES = [
  'Ana', 'Luis', 'María', 'José', 'Carmen', 'Juan', 'Lourdes', 'Carlos', 'Yesenia', 'Rafael',
  'Migdalia', 'Edwin', 'Ivette', 'Jorge', 'Wanda', 'Héctor', 'Noemí', 'Ángel', 'Yaritza', 'Miguel',
];
const LAST_NAMES = [
  'Rivera', 'Santiago', 'Colón', 'Ortiz', 'Vázquez', 'Rodríguez', 'Negrón', 'Torres', 'Díaz', 'Marrero',
  'Ramos', 'Cruz', 'Pagán', 'Morales', 'Otero', 'Quiñones', 'Rosado', 'Cintrón', 'Lebrón', 'Soto',
];

/** Conflict reasons keyed by shift id (the widget shows them in the tooltip). */
export const CONFLICT_REASON_TEXT = 'Se solapa con un turno en Dorado';

/** mulberry32: small seeded PRNG so every build produces the same fixtures. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pr(hour: number, dayIndex: number): string {
  // hour may exceed 23 (26 = 02:00 the next day); Date.UTC rolls the overflow into the next day.
  return new Date(WEEK_START + dayIndex * 86_400_000 + (hour + PR_OFFSET_HOURS) * 3_600_000).toISOString();
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function buildFixtures() {
  const rand = prng(20261203);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;

  const positionIdOf = (code: PositionCode) => `pos-${code.toLowerCase()}`;
  const positions: PositionDto[] = POSITION_CODES.map((code) => ({
    id: positionIdOf(code),
    restaurantId: RESTAURANT_ID,
    code,
    name: code,
    archived: false,
  }));

  // 60 ACTIVE staff plus 2 ENDED (filtered out of the rows; they get no shifts).
  const staff: StaffDto[] = Array.from({ length: 62 }, (_, i) => {
    const n = i + 1;
    const first = FIRST_NAMES[i % FIRST_NAMES.length];
    const last = LAST_NAMES[(i * 7) % LAST_NAMES.length];
    return {
      staffId: `stf-${pad(n, 3)}`,
      userId: `usr-${pad(n, 3)}`,
      displayName: `${first} ${last}`,
      engagement: i % 5 === 0 ? 'GIG' : 'PERMANENT',
      status: i < 60 ? 'ACTIVE' : 'ENDED',
    };
  });
  const active = staff.filter((s) => s.status === 'ACTIVE');

  // Local-time templates (hours in restaurant wall clock; >= 24 means after midnight).
  const templates: Array<[number, number]> = [
    [6, 14], [11, 16], [16, 22], [17, 23], [18, 26], [18, 26], [22, 26], [18, 26],
  ];

  const shifts: ShiftDto[] = [];
  const conflictReasons: Record<string, string> = {};
  let n = 0;

  // One person per day at most, so a person's own shifts never overlap (the server blocks that case).
  for (let day = 0; day < 7; day++) {
    const shuffled = [...active].sort(() => rand() - 0.5);
    const assigned = shuffled.slice(0, 24);
    const openCount = 4;

    for (const person of assigned) {
      const [from, to] = pick(templates);
      const gig = person.engagement === 'GIG' || rand() < 0.08;
      const draft = rand() < 0.08;
      const code = pick(POSITION_CODES);
      n += 1;
      shifts.push({
        id: `shf-${pad(n, 3)}`,
        restaurantId: RESTAURANT_ID,
        staffId: person.staffId,
        userId: person.userId,
        staffName: person.displayName,
        positionId: positionIdOf(code),
        positionCode: code,
        startAt: pr(from, day),
        endAt: pr(to, day),
        status: draft ? 'DRAFT' : 'ASSIGNED',
        source: gig ? 'GIG' : 'SCHEDULE',
        hourlyRateCents: gig ? 1500 : null,
        note: null,
        version: 1,
      });
    }

    for (let k = 0; k < openCount; k++) {
      const [from, to] = pick(templates);
      const code = pick(POSITION_CODES);
      n += 1;
      shifts.push({
        id: `shf-${pad(n, 3)}`,
        restaurantId: RESTAURANT_ID,
        staffId: null,
        userId: null,
        staffName: null,
        positionId: positionIdOf(code),
        positionCode: code,
        startAt: pr(from, day),
        endAt: pr(to, day),
        status: 'PUBLISHED',
        source: 'SCHEDULE',
        hourlyRateCents: null,
        note: null,
        version: 1,
      });
    }
  }

  // Special cases: one cancelled shift (day 2) and one conflict with a reason (day 3, first assigned person).
  const cancelled = shifts.find((s) => s.id === 'shf-' + pad(2 * 28 + 1, 3));
  if (cancelled) cancelled.status = 'CANCELLED';
  const conflict = shifts.find((s) => s.id === 'shf-' + pad(3 * 28 + 1, 3));
  if (conflict) conflictReasons[conflict.id] = CONFLICT_REASON_TEXT;

  return { restaurantId: RESTAURANT_ID, positions, staff, shifts, conflictReasons };
}

export const FIXTURES = buildFixtures();
