// T605: hard filters (each one, and their documented order), scores, ranking weights, and property tests over
// seeded random candidates: ranked items never violate a hard filter (incl. rate >= worker minimum), the output is
// deterministic and independent of input order, and every item has reasons from the dictionary (E20).
// T1306: on the worker side (PREFERENCES) preference misses are kept and flagged as mismatches; only blocked,
// occupied and rest gap still hide a gap.
import { describe, expect, it } from 'vitest';
import {
  CUISINE_REASONS,
  DEFAULT_CONFIG,
  MISMATCHES,
  REASONS,
  bandOf,
  covers,
  hardFilter,
  localDayHour,
  preferenceCheck,
  rank,
  restaurantScore,
  sharedCuisine,
  workerScore,
} from './engine';
import type { BusyRange, Candidate, Gap, PairFacts, Range, TimeBand, TipPolicy, WorkerPrefs } from './types';

const H = 3_600_000;
const iso = (t: number) => new Date(t).toISOString();
// Friday 2027-03-05 18:00–23:00 in Puerto Rico (UTC-4) = 22:00–03:00Z.
const START = Date.parse('2027-03-05T22:00:00.000Z');
const NOW = new Date(START - 72 * H);

const gap = (over: Partial<Gap> = {}): Gap => ({
  postingId: 'p1',
  restaurantId: 'r1',
  positionCode: 'SERVER',
  townCode: 'SAN_JUAN',
  startAt: iso(START),
  endAt: iso(START + 5 * H),
  hourlyRateCents: 1500,
  tipPolicy: 'POOLED',
  restaurantRatingAvg: null,
  restaurantRatingCount: 0,
  ...over,
});
const worker = (over: Partial<WorkerPrefs> = {}): WorkerPrefs => ({
  userId: 'w1',
  positions: ['SERVER'],
  townCodes: [],
  preferredDays: [],
  preferredBands: [],
  maxHoursPerWeek: null,
  minHourlyCents: null,
  minShiftMinutes: null,
  maxShiftMinutes: null,
  ratingAvg: null,
  ratingCount: 0,
  ...over,
});
const facts = (over: Partial<PairFacts> = {}): PairFacts => ({
  availability: [{ startAt: iso(START - 2 * H), endAt: iso(START + 8 * H) }],
  busy: [],
  scheduledMinutesThatWeek: 0,
  blocked: false,
  ...over,
});

describe('hardFilter: each filter', () => {
  it('passes a plain match', () => {
    expect(hardFilter(gap(), worker(), facts())).toEqual({ ok: true });
  });
  it.each<[string, Partial<Gap>, Partial<WorkerPrefs>, Partial<PairFacts>, string]>([
    ['blocked either direction', {}, {}, { blocked: true }, 'blocked'],
    ['position not listed', { positionCode: 'COOK' }, {}, {}, 'position'],
    ['town not in a non-empty list', {}, { townCodes: ['PONCE'] }, {}, 'town'],
    ['rate below the worker minimum', { hourlyRateCents: 1199 }, { minHourlyCents: 1200 }, {}, 'rate_below_minimum'],
    ['shorter than min shift', {}, { minShiftMinutes: 360 }, {}, 'shift_length'],
    ['longer than max shift', {}, { maxShiftMinutes: 240 }, {}, 'shift_length'],
    ['availability unknown (not shared)', {}, {}, { availability: null }, 'availability'],
    ['availability does not cover the end', {}, {}, { availability: [{ startAt: iso(START), endAt: iso(START + 4 * H) }] }, 'availability'],
    ['overlaps a busy block', {}, {}, { busy: [{ startAt: iso(START + 4 * H), endAt: iso(START + 6 * H), kind: 'OTHER' }] }, 'occupied'],
    ['work ends 7 h before', {}, {}, { busy: [{ startAt: iso(START - 15 * H), endAt: iso(START - 7 * H), kind: 'WORK' }] }, 'rest_gap'],
    ['work starts 7 h after', {}, {}, { busy: [{ startAt: iso(START + 12 * H), endAt: iso(START + 16 * H), kind: 'WORK' }] }, 'rest_gap'],
    ['hours cap exceeded', {}, { maxHoursPerWeek: 20 }, { scheduledMinutesThatWeek: 16 * 60 }, 'hours_cap'],
  ])('%s → %s', (_n, g, w, f, failed) => {
    expect(hardFilter(gap(g), worker(w), facts(f))).toEqual({ ok: false, failed });
  });
  it.each<[string, Partial<Gap>, Partial<WorkerPrefs>, Partial<PairFacts>]>([
    ['rate exactly at the minimum', { hourlyRateCents: 1200 }, { minHourlyCents: 1200 }, {}],
    ['town listed', {}, { townCodes: ['PONCE', 'SAN_JUAN'] }, {}],
    ['length exactly at the bounds', {}, { minShiftMinutes: 300, maxShiftMinutes: 300 }, {}],
    ['availability stitched from adjacent windows', {}, {}, {
      availability: [
        { startAt: iso(START + 2 * H), endAt: iso(START + 5 * H) },
        { startAt: iso(START - H), endAt: iso(START + 2 * H) },
      ],
    }],
    ['busy block touching the end (half-open)', {}, {}, { busy: [{ startAt: iso(START + 5 * H), endAt: iso(START + 6 * H), kind: 'OTHER' }] }],
    ['imported busy right before does not need a rest gap', {}, {}, { busy: [{ startAt: iso(START - 2 * H), endAt: iso(START), kind: 'OTHER' }] }],
    ['work ending exactly 8 h before', {}, {}, { busy: [{ startAt: iso(START - 12 * H), endAt: iso(START - 8 * H), kind: 'WORK' }] }],
    ['hours cap reached exactly', {}, { maxHoursPerWeek: 20 }, { scheduledMinutesThatWeek: 15 * 60 }],
  ])('passes: %s', (_n, g, w, f) => {
    expect(hardFilter(gap(g), worker(w), facts(f))).toEqual({ ok: true });
  });
  it('applies filters in the documented order (first failure wins)', () => {
    const allBad = {
      g: { positionCode: 'COOK', townCode: 'PONCE', hourlyRateCents: 100 } as Partial<Gap>,
      w: { townCodes: ['SAN_JUAN'], minHourlyCents: 1000, maxShiftMinutes: 60, maxHoursPerWeek: 1 } as Partial<WorkerPrefs>,
      f: { availability: null, busy: [{ startAt: iso(START), endAt: iso(START + H), kind: 'WORK' }], scheduledMinutesThatWeek: 6000 } as Partial<PairFacts>,
    };
    const order = ['blocked', 'position', 'town', 'rate_below_minimum', 'shift_length', 'availability', 'occupied', 'rest_gap', 'hours_cap'];
    const fixes: (() => void)[] = [
      () => (allBad.f.blocked = false),
      () => (allBad.g.positionCode = 'SERVER'),
      () => (allBad.g.townCode = 'SAN_JUAN'),
      () => (allBad.g.hourlyRateCents = 1500),
      () => (allBad.w.maxShiftMinutes = null),
      () => (allBad.f.availability = [{ startAt: iso(START - 2 * H), endAt: iso(START + 8 * H) }]),
      () => (allBad.f.busy = [{ startAt: iso(START - 9 * H), endAt: iso(START - 7 * H), kind: 'WORK' }]),
      () => (allBad.f.busy = []),
      () => (allBad.f.scheduledMinutesThatWeek = 0),
    ];
    allBad.f.blocked = true;
    allBad.w.maxHoursPerWeek = 1;
    for (let i = 0; i < order.length; i++) {
      expect(hardFilter(gap(allBad.g), worker(allBad.w), facts(allBad.f))).toEqual({ ok: false, failed: order[i] });
      fixes[i]!();
    }
    allBad.w.maxHoursPerWeek = null;
    expect(hardFilter(gap(allBad.g), worker(allBad.w), facts(allBad.f))).toEqual({ ok: true });
  });
});

describe('preferenceCheck (worker side, T1306)', () => {
  it('a plain match has no mismatches', () => {
    expect(preferenceCheck(gap(), worker(), facts())).toEqual({ ok: true, mismatches: [] });
  });
  it.each<[string, Partial<Gap>, Partial<WorkerPrefs>, Partial<PairFacts>, string]>([
    ['position not listed', { positionCode: 'COOK' }, {}, {}, MISMATCHES.position],
    ['town not in a non-empty list', {}, { townCodes: ['PONCE'] }, {}, MISMATCHES.town],
    ['rate below the worker minimum', { hourlyRateCents: 1199 }, { minHourlyCents: 1200 }, {}, MISMATCHES.rate],
    ['shorter than min shift', {}, { minShiftMinutes: 360 }, {}, MISMATCHES.shiftLength],
    ['longer than max shift', {}, { maxShiftMinutes: 240 }, {}, MISMATCHES.shiftLength],
    ['availability unknown', {}, {}, { availability: null }, MISMATCHES.schedule],
    ['availability does not cover the end', {}, {}, { availability: [{ startAt: iso(START), endAt: iso(START + 4 * H) }] }, MISMATCHES.schedule],
    ['over the weekly hours cap', {}, { maxHoursPerWeek: 20 }, { scheduledMinutesThatWeek: 16 * 60 }, MISMATCHES.hoursCap],
  ])('soft: %s → kept and flagged', (_n, g, w, f, key) => {
    expect(preferenceCheck(gap(g), worker(w), facts(f))).toEqual({ ok: true, mismatches: [key] });
    // The owner side still hides it.
    expect(hardFilter(gap(g), worker(w), facts(f)).ok).toBe(false);
  });
  it.each<[string, Partial<PairFacts>, string]>([
    ['blocked either direction', { blocked: true }, 'blocked'],
    ['overlaps a busy block', { busy: [{ startAt: iso(START + 4 * H), endAt: iso(START + 6 * H), kind: 'OTHER' }] }, 'occupied'],
    ['work ends 7 h before', { busy: [{ startAt: iso(START - 15 * H), endAt: iso(START - 7 * H), kind: 'WORK' }] }, 'rest_gap'],
  ])('hard: %s → hidden', (_n, f, failed) => {
    expect(preferenceCheck(gap({ positionCode: 'COOK' }), worker({ minHourlyCents: 9999 }), facts(f))).toEqual({ ok: false, failed });
  });
  it('lists every miss in a fixed order', () => {
    const out = preferenceCheck(
      gap({ positionCode: 'COOK', townCode: 'PONCE', hourlyRateCents: 1000 }),
      worker({ townCodes: ['SAN_JUAN'], minHourlyCents: 1500, maxShiftMinutes: 240, maxHoursPerWeek: 4 }),
      facts({ availability: [] }),
    );
    expect(out).toEqual({ ok: true, mismatches: Object.values(MISMATCHES) });
  });
});

describe('time helpers', () => {
  it('local weekday and band in Puerto Rico', () => {
    expect(localDayHour(iso(START), 'America/Puerto_Rico')).toEqual({ weekday: 4, hour: 18 });
    expect(localDayHour('2027-03-08T03:30:00.000Z', 'America/Puerto_Rico')).toEqual({ weekday: 6, hour: 23 });
    expect([4, 5, 10, 11, 13, 14, 16, 17, 21, 22, 23].map(bandOf)).toEqual([
      'LATE', 'MORNING', 'MORNING', 'LUNCH', 'LUNCH', 'AFTERNOON', 'AFTERNOON', 'DINNER', 'DINNER', 'LATE', 'LATE',
    ]);
  });
  it('covers handles gaps, unsorted and empty windows', () => {
    const g: Range = { startAt: iso(START), endAt: iso(START + 4 * H) };
    expect(covers([], g)).toBe(false);
    expect(covers([{ startAt: iso(START), endAt: iso(START + H) }, { startAt: iso(START + 2 * H), endAt: iso(START + 4 * H) }], g)).toBe(false);
    expect(covers([{ startAt: iso(START + H), endAt: iso(START + 4 * H) }, { startAt: iso(START - H), endAt: iso(START + H) }], g)).toBe(true);
  });
  it('rejects invalid timestamps instead of silently passing', () => {
    expect(() => hardFilter(gap({ startAt: 'nope' }), worker(), facts())).toThrow(RangeError);
  });
});

describe('scores', () => {
  it('restaurantScore: urgency, rating, reliability and experience raise the score and add reasons', () => {
    const base = restaurantScore(gap(), worker(), facts(), NOW);
    const strong = restaurantScore(
      gap({ startAt: iso(NOW.getTime() + 6 * H), endAt: iso(NOW.getTime() + 11 * H) }),
      worker({ ratingAvg: 4.9, ratingCount: 20 }),
      facts({ reliability: 1, positionExperience: 12 }),
      NOW,
    );
    expect(strong.score).toBeGreaterThan(base.score);
    expect(strong.score).toBeLessThanOrEqual(1);
    expect(strong.reasons).toEqual([REASONS.urgent, REASONS.topRated, REASONS.reliable, REASONS.experienced]);
    expect(base.reasons).toEqual([]);
  });
  it('few ratings are shrunk toward the prior', () => {
    const one = restaurantScore(gap(), worker({ ratingAvg: 5, ratingCount: 1 }), facts(), NOW).score;
    const many = restaurantScore(gap(), worker({ ratingAvg: 5, ratingCount: 50 }), facts(), NOW).score;
    expect(many).toBeGreaterThan(one);
  });
  it('workerScore: preferred day/band, rate headroom, tips, town and restaurant rating', () => {
    const neutral = workerScore(gap(), worker());
    const fit = workerScore(
      gap({ hourlyRateCents: 1800, restaurantRatingAvg: 4.8, restaurantRatingCount: 10 }),
      worker({ preferredDays: [4], preferredBands: ['DINNER'], minHourlyCents: 1200, preferredTipPolicies: ['POOLED'], townCodes: ['SAN_JUAN'] }),
    );
    const misfit = workerScore(
      gap({ hourlyRateCents: 1200 }),
      worker({ preferredDays: [0], preferredBands: ['MORNING'], minHourlyCents: 1200, preferredTipPolicies: ['NONE'] }),
    );
    expect(fit.score).toBeGreaterThan(neutral.score);
    expect(neutral.score).toBeGreaterThan(misfit.score);
    expect(fit.reasons).toEqual([
      REASONS.preferredDay,
      REASONS.preferredBand,
      REASONS.rateAboveMinimum,
      REASONS.tipPolicyPreferred,
      REASONS.preferredTown,
      REASONS.wellRatedRestaurant,
    ]);
    expect(misfit.reasons).toEqual([]);
  });
});

describe('rank', () => {
  const cand = (id: string, w: Partial<WorkerPrefs>, f: Partial<PairFacts> = {}, g: Partial<Gap> = {}): Candidate => ({
    gap: gap(g),
    worker: worker({ userId: id, ...w }),
    facts: facts(f),
  });

  it('drops hard-filter failures and orders by score', () => {
    const out = rank(
      [
        cand('low', {}),
        cand('blocked', { ratingAvg: 5, ratingCount: 99 }, { blocked: true }),
        cand('high', { ratingAvg: 5, ratingCount: 30 }, { reliability: 1, positionExperience: 20 }),
      ],
      'FILL_GAPS',
      NOW,
    );
    expect(out.map((r) => r.candidate.worker.userId)).toEqual(['high', 'low']);
    expect(out[0]!.reasons[0]).toBe(REASONS.available);
  });

  it('mode weights: FILL_GAPS favours the restaurant side, PREFERENCES the worker side', () => {
    const goodForRestaurant = cand('r', { ratingAvg: 5, ratingCount: 40 }, { reliability: 1, positionExperience: 20 });
    const goodForWorker = cand('w', { preferredDays: [4], preferredBands: ['DINNER'], minHourlyCents: 1000, townCodes: ['SAN_JUAN'] });
    expect(rank([goodForRestaurant, goodForWorker], 'FILL_GAPS', NOW)[0]!.candidate.worker.userId).toBe('r');
    expect(rank([goodForRestaurant, goodForWorker], 'PREFERENCES', NOW)[0]!.candidate.worker.userId).toBe('w');
    expect(DEFAULT_CONFIG.weights).toEqual({ FILL_GAPS: { restaurant: 0.7, worker: 0.3 }, PREFERENCES: { restaurant: 0.3, worker: 0.7 } });
  });

  it('PREFERENCES keeps preference misses flagged: none first by score, then fewest mismatches, then score', () => {
    const g = (postingId: string, over: Partial<Gap> = {}) => gap({ postingId, ...over });
    const w = worker({ townCodes: ['SAN_JUAN'], minHourlyCents: 1500 });
    const c = (gp: Gap, f: Partial<PairFacts> = {}): Candidate => ({ gap: gp, worker: w, facts: facts(f) });
    const out = rank(
      [
        c(g('two', { townCode: 'PONCE', hourlyRateCents: 1400 })), // town + rate
        c(g('one-rich', { townCode: 'PONCE', hourlyRateCents: 3000 })), // town only, high score
        c(g('one-poor', { hourlyRateCents: 1400 })), // rate only, lower score
        c(g('in-low', { hourlyRateCents: 1500 })), // within preferences, lower score
        c(g('in-high', { hourlyRateCents: 3000 })), // within preferences, higher score
        c(g('busy'), { busy: [{ startAt: iso(START), endAt: iso(START + H), kind: 'OTHER' }] }), // hidden
        c(g('blocked', { positionCode: 'COOK' }), { blocked: true }), // hidden
      ],
      'PREFERENCES',
      NOW,
    );
    expect(out.map((r) => r.candidate.gap.postingId)).toEqual(['in-high', 'in-low', 'one-rich', 'one-poor', 'two']);
    expect(out.map((r) => r.mismatches.length)).toEqual([0, 0, 1, 1, 2]);
    expect(out.find((r) => r.candidate.gap.postingId === 'two')!.mismatches).toEqual([MISMATCHES.town, MISMATCHES.rate]);
    // A flagged item still ranks below every in-preference item, whatever its score.
    expect(out.find((r) => r.candidate.gap.postingId === 'one-rich')!.score).toBeGreaterThan(out[1]!.score);
  });

  it('FILL_GAPS never flags: a preference miss still hides the candidate', () => {
    const out = rank([cand('ok', {}), cand('far', { townCodes: ['PONCE'] })], 'FILL_GAPS', NOW);
    expect(out.map((r) => r.candidate.worker.userId)).toEqual(['ok']);
    expect(out[0]!.mismatches).toEqual([]);
  });

  it('ties break by postingId then userId', () => {
    const out = rank([cand('b', {}), cand('a', {}), cand('a', {}, {}, { postingId: 'p0' })], 'FILL_GAPS', NOW);
    expect(out.map((r) => `${r.candidate.gap.postingId}/${r.candidate.worker.userId}`)).toEqual(['p0/a', 'p1/a', 'p1/b']);
  });
});

// ── Property tests (seeded; no extra dependency) ──

function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const POSITIONS = ['SERVER', 'BUSSER', 'HOST', 'BARTENDER', 'COOK'];
const TOWNS = ['SAN_JUAN', 'PONCE', 'CAGUAS', 'BAYAMON'];
const BANDS: TimeBand[] = ['MORNING', 'LUNCH', 'AFTERNOON', 'DINNER', 'LATE'];
const TIPS: TipPolicy[] = ['POOLED', 'INDIVIDUAL', 'NONE'];

function randomCandidate(r: () => number, i: number): Candidate {
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  const some = <T,>(xs: readonly T[]) => xs.filter(() => r() < 0.4);
  const maybe = <T,>(v: T) => (r() < 0.5 ? v : null);
  const start = START + Math.floor(r() * 10 * 24) * H;
  const len = (2 + Math.floor(r() * 10)) * H;
  const g: Gap = {
    postingId: `p${Math.floor(r() * 5)}`,
    restaurantId: 'r1',
    positionCode: pick(POSITIONS),
    townCode: pick(TOWNS),
    startAt: iso(start),
    endAt: iso(start + len),
    hourlyRateCents: 800 + Math.floor(r() * 1500),
    tipPolicy: pick(TIPS),
    restaurantRatingAvg: maybe(1 + r() * 4),
    restaurantRatingCount: Math.floor(r() * 20),
  };
  const ratingCount = Math.floor(r() * 30);
  const w: WorkerPrefs = {
    userId: `w${i}`,
    positions: some(POSITIONS).length ? some(POSITIONS) : [pick(POSITIONS)],
    townCodes: some(TOWNS),
    preferredDays: some([0, 1, 2, 3, 4, 5, 6]),
    preferredBands: some(BANDS),
    maxHoursPerWeek: maybe(10 + Math.floor(r() * 40)),
    minHourlyCents: maybe(800 + Math.floor(r() * 1200)),
    minShiftMinutes: maybe(60 + Math.floor(r() * 240)),
    maxShiftMinutes: maybe(240 + Math.floor(r() * 480)),
    preferredTipPolicies: some(TIPS),
    ratingAvg: ratingCount ? 1 + r() * 4 : null,
    ratingCount,
  };
  const off = (h: number) => iso(start + h * H);
  const busy: BusyRange[] = [];
  for (let k = Math.floor(r() * 3); k > 0; k--) {
    const s = -30 + Math.floor(r() * 60);
    busy.push({ startAt: off(s), endAt: off(s + 1 + Math.floor(r() * 6)), kind: r() < 0.7 ? 'WORK' : 'OTHER' });
  }
  const f: PairFacts = {
    availability: r() < 0.15 ? null : [{ startAt: off(-Math.floor(r() * 4)), endAt: iso(start + len + Math.floor(r() * 3 - 1) * H) }],
    busy,
    scheduledMinutesThatWeek: Math.floor(r() * 50) * 60,
    blocked: r() < 0.1,
    positionExperience: Math.floor(r() * 15),
    reliability: maybe(r()),
  };
  return { gap: g, worker: w, facts: f };
}

/**
 * Independent re-statement of every hard rule, written without the engine's helpers. `worker` marks the rules that
 * still hide a gap on the worker side; the others are preferences (`soft`, reported as that MISMATCHES key).
 */
function ruleViolations(c: Candidate): { rule: string; worker: boolean; soft?: string }[] {
  const { gap: g, worker: w, facts: f } = c;
  const s = Date.parse(g.startAt);
  const e = Date.parse(g.endAt);
  const minutes = (e - s) / 60_000;
  const out: { rule: string; worker: boolean; soft?: string }[] = [];
  if (f.blocked) out.push({ rule: 'blocked', worker: true });
  if (!w.positions.includes(g.positionCode)) out.push({ rule: 'position', worker: false, soft: MISMATCHES.position });
  if (w.townCodes.length && !w.townCodes.includes(g.townCode)) out.push({ rule: 'town', worker: false, soft: MISMATCHES.town });
  if (w.minHourlyCents !== null && g.hourlyRateCents < w.minHourlyCents) out.push({ rule: 'rate', worker: false, soft: MISMATCHES.rate });
  if ((w.minShiftMinutes !== null && minutes < w.minShiftMinutes) || (w.maxShiftMinutes !== null && minutes > w.maxShiftMinutes)) {
    out.push({ rule: 'length', worker: false, soft: MISMATCHES.shiftLength });
  }
  let uncovered = !f.availability;
  for (let t = s; !uncovered && t < e; t += 60_000) {
    if (!f.availability!.some((a) => Date.parse(a.startAt) <= t && t < Date.parse(a.endAt))) uncovered = true;
  }
  if (uncovered) out.push({ rule: 'availability', worker: false, soft: MISMATCHES.schedule });
  for (const b of f.busy) {
    const bs = Date.parse(b.startAt);
    const be = Date.parse(b.endAt);
    if (bs < e && s < be) out.push({ rule: 'overlap', worker: true });
    else if (b.kind === 'WORK' && (bs >= e ? bs - e : s - be) < 8 * H) out.push({ rule: 'rest', worker: true });
  }
  if (w.maxHoursPerWeek !== null && f.scheduledMinutesThatWeek + minutes > w.maxHoursPerWeek * 60) {
    out.push({ rule: 'hours', worker: false, soft: MISMATCHES.hoursCap });
  }
  return out;
}

describe('properties (E20)', () => {
  const KEYS = new Set<string>(Object.values(REASONS));
  const SOFT_ORDER: string[] = Object.values(MISMATCHES);

  const checkItems = (out: ReturnType<typeof rank>) => {
    for (const o of out) {
      expect(o.reasons.length).toBeGreaterThan(0);
      expect(o.reasons[0]).toBe(REASONS.available);
      for (const k of o.reasons) expect(KEYS.has(k), k).toBe(true);
      expect(new Set(o.reasons).size).toBe(o.reasons.length);
      expect(o.score).toBeGreaterThanOrEqual(0);
      expect(o.score).toBeLessThanOrEqual(1);
      // Rate >= worker minimum unless the item says so.
      if (o.candidate.worker.minHourlyCents !== null && !o.mismatches.includes(MISMATCHES.rate)) {
        expect(o.candidate.gap.hourlyRateCents).toBeGreaterThanOrEqual(o.candidate.worker.minHourlyCents);
      }
    }
  };

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('seed %i: FILL_GAPS items never violate a hard filter; filtered-out items do', (seed) => {
    const r = prng(seed);
    const cands = Array.from({ length: 300 }, (_, i) => randomCandidate(r, i));
    const out = rank(cands, 'FILL_GAPS', NOW);
    const kept = new Set(out.map((o) => o.candidate));
    for (const c of cands) {
      const v = ruleViolations(c);
      expect(v.length === 0, `${c.worker.userId}: ${v.map((x) => x.rule).join(',')}`).toBe(kept.has(c));
    }
    for (const o of out) expect(o.mismatches).toEqual([]);
    checkItems(out);
    for (let i = 1; i < out.length; i++) expect(out[i - 1]!.score).toBeGreaterThanOrEqual(out[i]!.score);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('seed %i: PREFERENCES hides only blocked/busy/rest gaps and flags every preference miss', (seed) => {
    const r = prng(seed);
    const cands = Array.from({ length: 300 }, (_, i) => randomCandidate(r, i));
    const out = rank(cands, 'PREFERENCES', NOW);
    const byCandidate = new Map(out.map((o) => [o.candidate, o]));
    for (const c of cands) {
      const v = ruleViolations(c);
      const hidden = v.some((x) => x.worker);
      expect(!hidden, `${c.worker.userId}: ${v.map((x) => x.rule).join(',')}`).toBe(byCandidate.has(c));
      if (!hidden) {
        const soft = SOFT_ORDER.filter((k) => v.some((x) => x.soft === k));
        expect(byCandidate.get(c)!.mismatches).toEqual(soft);
      }
    }
    checkItems(out);
    // Fewest mismatches first, then score desc.
    for (let i = 1; i < out.length; i++) {
      const [a, b] = [out[i - 1]!, out[i]!];
      expect(a.mismatches.length).toBeLessThanOrEqual(b.mismatches.length);
      if (a.mismatches.length === b.mismatches.length) expect(a.score).toBeGreaterThanOrEqual(b.score);
    }
    // The generator produces both clean and flagged items.
    expect(out.some((o) => o.mismatches.length === 0)).toBe(true);
    expect(out.some((o) => o.mismatches.length > 0)).toBe(true);
  });

  it.each([11, 12, 13])('seed %i: deterministic and independent of input order', (seed) => {
    const r = prng(seed);
    const cands = Array.from({ length: 200 }, (_, i) => randomCandidate(r, i));
    const shuffled = [...cands];
    const r2 = prng(seed * 7);
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(r2() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
    }
    const key = (xs: ReturnType<typeof rank>) => xs.map((o) => `${o.candidate.gap.postingId}/${o.candidate.worker.userId}:${o.score}:${o.reasons.join(',')}`);
    const a = rank(cands, 'FILL_GAPS', NOW);
    expect(key(rank(cands, 'FILL_GAPS', NOW))).toEqual(key(a));
    expect(key(rank(shuffled, 'FILL_GAPS', NOW))).toEqual(key(a));
  });

  it('the generator exercises both outcomes', () => {
    const r = prng(99);
    const cands = Array.from({ length: 500 }, (_, i) => randomCandidate(r, i));
    const kept = rank(cands, 'FILL_GAPS', NOW).length;
    expect(kept).toBeGreaterThan(10);
    expect(kept).toBeLessThan(cands.length);
  });
});

// T1703: cuisine is a soft plus. A shared cuisine adds cuisineBump to both scores and one reason line; no shared
// cuisine (or an empty list) changes nothing; it never hides a gap and never adds a mismatch.
describe('cuisine (T1703)', () => {
  const BUMP = DEFAULT_CONFIG.cuisineBump;
  const NOW_RANK = NOW;
  // The gap's weekday is Friday (4); a worker who prefers Tuesday (1) misses the day, one who prefers Friday fits it.
  const FRIDAY = 4;
  const TUESDAY = 1;

  it('sharedCuisine: the first code of the worker\'s list that the restaurant also lists; null otherwise', () => {
    expect(sharedCuisine(['ITALIANA', 'CRIOLLA'], ['CRIOLLA', 'ITALIANA'])).toBe('CRIOLLA');
    expect(sharedCuisine(['ITALIANA'], ['ITALIANA', 'CRIOLLA'])).toBe('ITALIANA');
    expect(sharedCuisine(['MEXICANA'], ['CRIOLLA'])).toBeNull();
    expect(sharedCuisine([], ['CRIOLLA'])).toBeNull();
    expect(sharedCuisine(['CRIOLLA'], [])).toBeNull();
    expect(sharedCuisine(undefined, ['CRIOLLA'])).toBeNull();
    expect(sharedCuisine(['CRIOLLA'], undefined)).toBeNull();
  });

  it('workerScore: a shared cuisine adds the worker line and exactly cuisineBump', () => {
    const plain = workerScore(gap(), worker());
    const shared = workerScore(gap({ cuisineTypes: ['CRIOLLA', 'PARRILLA'] }), worker({ cuisineTypes: ['PARRILLA', 'CRIOLLA'] }));
    expect(shared.reasons).toEqual([CUISINE_REASONS.worker('PARRILLA')]);
    expect(shared.score - plain.score).toBeCloseTo(BUMP, 9);
    expect(plain.reasons).toEqual([]);
  });

  it('restaurantScore: a shared cuisine adds the owner line and exactly cuisineBump', () => {
    const plain = restaurantScore(gap(), worker(), facts(), NOW_RANK);
    const shared = restaurantScore(gap({ cuisineTypes: ['CRIOLLA'] }), worker({ cuisineTypes: ['CRIOLLA'] }), facts(), NOW_RANK);
    expect(shared.reasons).toEqual([CUISINE_REASONS.restaurant('CRIOLLA')]);
    expect(shared.score - plain.score).toBeCloseTo(BUMP, 9);
  });

  it('no cuisine on either side, an empty list, or no overlap changes nothing', () => {
    const base = { w: workerScore(gap(), worker()), r: restaurantScore(gap(), worker(), facts(), NOW_RANK) };
    for (const [g, w] of [
      [gap({ cuisineTypes: [] }), worker({ cuisineTypes: ['CRIOLLA'] })],
      [gap({ cuisineTypes: ['ITALIANA'] }), worker({ cuisineTypes: ['CRIOLLA'] })],
      [gap({ cuisineTypes: ['CRIOLLA'] }), worker({ cuisineTypes: [] })],
      [gap(), worker({ cuisineTypes: ['CRIOLLA'] })],
    ] as const) {
      expect(workerScore(g, w)).toEqual(base.w);
      expect(restaurantScore(g, w, facts(), NOW_RANK)).toEqual(base.r);
    }
  });

  it('rank: with no cuisine anywhere, every item matches the output without the field (both modes)', () => {
    const plainGap = gap();
    const emptyGap = gap({ cuisineTypes: [] });
    const w = worker({ preferredDays: [FRIDAY] });
    const withoutField = rank([{ gap: plainGap, worker: worker({ preferredDays: [FRIDAY] }), facts: facts() }], 'PREFERENCES', NOW_RANK);
    const withEmpty = rank([{ gap: emptyGap, worker: { ...w, cuisineTypes: [] }, facts: facts() }], 'PREFERENCES', NOW_RANK);
    const scoring = (r: ReturnType<typeof rank>) => r.map(({ score, restaurantScore, workerScore, reasons, mismatches }) => ({ score, restaurantScore, workerScore, reasons, mismatches }));
    expect(scoring(withEmpty)).toEqual(scoring(withoutField));
    const fillWithout = rank([{ gap: plainGap, worker: worker(), facts: facts() }], 'FILL_GAPS', NOW_RANK);
    const fillWith = rank([{ gap: gap({ cuisineTypes: ['MEXICANA'] }), worker: worker({ cuisineTypes: ['CRIOLLA'] }), facts: facts() }], 'FILL_GAPS', NOW_RANK);
    expect(fillWith[0]!.score).toBe(fillWithout[0]!.score);
    expect(fillWith[0]!.reasons).toEqual(fillWithout[0]!.reasons);
  });

  it('orders the shared-cuisine candidate higher when the rest is equal (PREFERENCES and FILL_GAPS)', () => {
    // Same worker, same facts, same gap except the posting: p1 sorts first on id, so only the bump can put p2 first.
    const shared = { gap: gap({ postingId: 'p2', cuisineTypes: ['CRIOLLA'] }), worker: worker({ cuisineTypes: ['CRIOLLA'] }), facts: facts() };
    const plain = { gap: gap({ postingId: 'p1' }), worker: worker({ cuisineTypes: ['CRIOLLA'] }), facts: facts() };
    const pref = rank([plain, shared], 'PREFERENCES', NOW_RANK);
    expect(pref.map((r) => r.candidate.gap.postingId)).toEqual(['p2', 'p1']);
    expect(pref[0]!.score).toBeGreaterThan(pref[1]!.score);
    const fill = rank([plain, shared], 'FILL_GAPS', NOW_RANK);
    expect(fill.map((r) => r.candidate.gap.postingId)).toEqual(['p2', 'p1']);
  });

  it('shows each side only its own line: the worker line in PREFERENCES, the owner line in FILL_GAPS', () => {
    const c = { gap: gap({ cuisineTypes: ['CRIOLLA'] }), worker: worker({ cuisineTypes: ['CRIOLLA'] }), facts: facts() };
    const pref = rank([c], 'PREFERENCES', NOW_RANK)[0]!;
    expect(pref.reasons).toContain(CUISINE_REASONS.worker('CRIOLLA'));
    expect(pref.reasons).not.toContain(CUISINE_REASONS.restaurant('CRIOLLA'));
    const fill = rank([c], 'FILL_GAPS', NOW_RANK)[0]!;
    expect(fill.reasons).toContain(CUISINE_REASONS.restaurant('CRIOLLA'));
    expect(fill.reasons).not.toContain(CUISINE_REASONS.worker('CRIOLLA'));
    expect(fill.reasons[0]).toBe(REASONS.available);
  });

  it('never outranks a clearly better fit: one preferred day beats a shared cuisine (PREFERENCES)', () => {
    // A fits the worker's preferred day; B shares a cuisine but misses the day (Tuesday preferred). A must rank first.
    const a = { gap: gap({ postingId: 'p2' }), worker: worker({ preferredDays: [FRIDAY] }), facts: facts() };
    const b = { gap: gap({ postingId: 'p1', cuisineTypes: ['CRIOLLA'] }), worker: worker({ preferredDays: [TUESDAY], cuisineTypes: ['CRIOLLA'] }), facts: facts() };
    const ranked = rank([b, a], 'PREFERENCES', NOW_RANK);
    expect(ranked.map((r) => r.candidate.gap.postingId)).toEqual(['p2', 'p1']);
  });

  it('never outranks a clearly better fit: higher reliability beats a shared cuisine (FILL_GAPS)', () => {
    const reliable = { gap: gap({ postingId: 'p2' }), worker: worker(), facts: facts({ reliability: 1 }) };
    const shared = { gap: gap({ postingId: 'p1', cuisineTypes: ['CRIOLLA'] }), worker: worker({ cuisineTypes: ['CRIOLLA'] }), facts: facts({ reliability: 0.5 }) };
    const ranked = rank([shared, reliable], 'FILL_GAPS', NOW_RANK);
    expect(ranked.map((r) => r.candidate.gap.postingId)).toEqual(['p2', 'p1']);
  });

  it('is never a mismatch and never hides a gap: a missed preference is still listed alone', () => {
    const c = {
      gap: gap({ townCode: 'PONCE', cuisineTypes: ['CRIOLLA'] }),
      worker: worker({ townCodes: ['SAN_JUAN'], cuisineTypes: ['CRIOLLA'] }),
      facts: facts(),
    };
    const [item] = rank([c], 'PREFERENCES', NOW_RANK);
    expect(item!.mismatches).toEqual([MISMATCHES.town]);
    const [withoutCuisine] = rank([{ ...c, gap: gap({ townCode: 'PONCE' }), worker: worker({ townCodes: ['SAN_JUAN'] }) }], 'PREFERENCES', NOW_RANK);
    expect(item!.mismatches).toEqual(withoutCuisine!.mismatches);
    expect(hardFilter(c.gap, c.worker, c.facts).ok).toBe(hardFilter(gap({ townCode: 'PONCE' }), worker({ townCodes: ['SAN_JUAN'] }), facts()).ok);
  });
});
