// Crowded week for /dev/scheduler/board (T1307, dev only): the owner board's layout stand-in. Several shifts per
// person and day, the widest time label ("12:45–10:00 p. m."), long and duplicate names (so full names show), a
// person without shifts ("Sin puesto"), open shifts and a gig worker booked from the marketplace (not on the roster,
// so the board puts them in the "Gigs" group). Deterministic: same output on server and client.
// Week of 2026-11-30 (Monday) to 2026-12-06 (Sunday), Puerto Rico (UTC-4, no DST).
import type { PositionCode, PositionDto, ShiftDto, ShiftStatus, StaffDto } from '@mesero/contracts';

export const CROWDED_WEEK_START = '2026-11-30';
export const CROWDED_TODAY = '2026-12-03';
const RESTAURANT_ID = 'rest-dev';
const WEEK_START = Date.UTC(2026, 10, 30);
const PR_OFFSET_HOURS = 4;

const CODES: PositionCode[] = ['SERVER', 'BARTENDER', 'COOK', 'HOST', 'DISHWASHER'];
const positionId = (code: PositionCode) => `pos-${code.toLowerCase()}`;

/** Local wall-clock hour (fractions allowed, >= 24 is after midnight) on day `day` of the week, as ISO UTC. */
function pr(day: number, hour: number): string {
  return new Date(WEEK_START + day * 86_400_000 + (hour + PR_OFFSET_HOURS) * 3_600_000).toISOString();
}

const STAFF: Array<[id: string, name: string]> = [
  ['stf-01', 'María de los Ángeles Rodríguez Quiñones'],
  ['stf-02', 'María del Carmen Rivera Santiago'], // same short name as stf-01, so both show in full
  ['stf-03', 'José Ramón Rosado Cintrón'],
  ['stf-04', 'Ana Colón'],
  ['stf-05', 'Luis Ortiz'],
  ['stf-06', 'Wanda Marrero'],
  ['stf-07', 'Héctor Pagán'],
  ['stf-08', 'Noemí Lebrón'], // no shifts this week: "Sin puesto"
];

/** Three back-to-back slots per day; the middle one is the widest label in the week view. */
const SLOTS: Array<[from: number, to: number]> = [
  [6, 11.25],
  [12.75, 22],
  [22.5, 26],
];

export function buildCrowdedWeek() {
  const positions: PositionDto[] = CODES.map((code) => ({
    id: positionId(code),
    restaurantId: RESTAURANT_ID,
    code,
    name: code,
    archived: false,
  }));
  const staff: StaffDto[] = STAFF.map(([staffId, displayName]) => ({
    staffId,
    userId: `usr-${staffId}`,
    displayName,
    engagement: 'PERMANENT',
    status: 'ACTIVE',
  }));

  const shifts: ShiftDto[] = [];
  let n = 0;
  const add = (
    day: number,
    [from, to]: [number, number],
    code: PositionCode,
    who: { staffId: string; staffName: string } | null,
    status: ShiftStatus,
    source: ShiftDto['source'] = 'SCHEDULE',
  ) => {
    n += 1;
    shifts.push({
      id: `crowd-${String(n).padStart(3, '0')}`,
      restaurantId: RESTAURANT_ID,
      staffId: who?.staffId ?? null,
      userId: who ? `usr-${who.staffId}` : null,
      staffName: who?.staffName ?? null,
      positionId: positionId(code),
      positionCode: code,
      startAt: pr(day, from),
      endAt: pr(day, to),
      status,
      source,
      hourlyRateCents: source === 'GIG' ? 1500 : null,
      note: null,
      version: 1,
    });
  };

  for (let day = 0; day < 7; day++) {
    // The first three people (the long names) work all three slots every day; the next four work one or two.
    STAFF.slice(0, 7).forEach(([staffId, staffName], p) => {
      const who = { staffId, staffName };
      const code = CODES[p % CODES.length]!;
      const slots = p < 3 ? SLOTS : SLOTS.filter((_, k) => (k + p + day) % 3 !== 0);
      slots.forEach((slot, k) => {
        const status: ShiftStatus = (day + k + p) % 9 === 0 ? 'DRAFT' : (day + k + p) % 13 === 0 ? 'CANCELLED' : 'ASSIGNED';
        add(day, slot, code, who, status);
      });
    });
    // Two open shifts a day.
    add(day, SLOTS[1]!, 'SERVER', null, 'PUBLISHED');
    add(day, SLOTS[2]!, 'BARTENDER', null, 'PUBLISHED');
    // A gig worker (not on the roster) on four days.
    if (day % 2 === 0) add(day, SLOTS[1]!, 'SERVER', { staffId: 'gig-01', staffName: 'Yahaira Lebrón Cintrón' }, 'ASSIGNED', 'GIG');
  }

  return { restaurantId: RESTAURANT_ID, positions, staff, shifts };
}

export const CROWDED = buildCrowdedWeek();
