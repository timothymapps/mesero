// Unit tests for the sidebar resolver (T1206) over an in-memory Core. The DB test (links.db.test.ts) runs the same
// rules against the real migration and its default rows.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NavGroup } from '../../components/Layout/nav-groups';
import { isInternalHref, labelFor, resetNavWarnings, resolveNav, type NavDb, type NavFlags } from './links';

type Role = 'OWNER' | 'MANAGER' | 'STAFF';
type Status = 'ACTIVE' | 'ENDED' | 'INVITED';
type LinkRow = {
  id: string;
  audience: 'OWNER' | 'EMPLOYEE' | 'WORKER' | 'ANY';
  scope: 'GLOBAL' | 'RESTAURANT';
  labelKey: string;
  href: string;
  icon: string;
  sortOrder: number;
  enabled: boolean;
  featureFlag: string | null;
  ownerOnly: boolean;
};

const link = (l: Partial<LinkRow> & Pick<LinkRow, 'id' | 'audience' | 'labelKey' | 'href' | 'icon' | 'sortOrder'>): LinkRow => ({
  scope: l.href.includes('{restaurantId}') ? 'RESTAURANT' : 'GLOBAL',
  enabled: true,
  featureFlag: null,
  ownerOnly: false,
  ...l,
});

// Mirrors the migration's default rows (the DB test checks the real ones).
const DEFAULT_LINKS: LinkRow[] = [
  link({ id: 'any-restaurants', audience: 'ANY', labelKey: 'nav.links.restaurants', href: '/restaurants', icon: 'Store', sortOrder: 10 }),
  link({ id: 'owner-billing', audience: 'OWNER', labelKey: 'nav.links.billing', href: '/billing', icon: 'Receipt', sortOrder: 20, featureFlag: 'SUBSCRIPTION_REQUIRED', ownerOnly: true }),
  link({ id: 'owner-schedule', audience: 'OWNER', labelKey: 'nav.links.schedule', href: '/schedule/{restaurantId}', icon: 'CalendarDays', sortOrder: 100 }),
  link({ id: 'owner-team', audience: 'OWNER', labelKey: 'nav.links.team', href: '/team/{restaurantId}', icon: 'Users', sortOrder: 110, ownerOnly: true }),
  link({ id: 'owner-fill-gaps', audience: 'OWNER', labelKey: 'nav.links.fillGaps', href: '/schedule/{restaurantId}/gaps', icon: 'CalendarPlus', sortOrder: 120 }),
  link({ id: 'employee-shifts', audience: 'EMPLOYEE', labelKey: 'nav.links.myShifts', href: '/me/shifts', icon: 'CalendarCheck', sortOrder: 200 }),
  link({ id: 'employee-hours', audience: 'EMPLOYEE', labelKey: 'nav.links.hours', href: '/me/hours', icon: 'Clock', sortOrder: 250 }),
  link({ id: 'worker-shifts', audience: 'WORKER', labelKey: 'nav.links.myShifts', href: '/me/shifts', icon: 'CalendarCheck', sortOrder: 200 }),
  link({ id: 'worker-for-you', audience: 'WORKER', labelKey: 'nav.links.forYou', href: '/for-you', icon: 'Sparkles', sortOrder: 230 }),
];

let memberships: { userId: string; restaurantId: string; role: Role; status: Status }[];
let restaurants: Record<string, string>;
let links: LinkRow[];
let profiles: string[];

const fakeDb = {
  membership: {
    findMany: vi.fn(async ({ where }: { where: { userId: string; status: Status } }) =>
      memberships
        .filter((m) => m.userId === where.userId && m.status === where.status)
        .map((m) => ({ role: m.role, restaurantId: m.restaurantId, restaurant: { name: restaurants[m.restaurantId] } })),
    ),
  },
  navLink: {
    findMany: vi.fn(async ({ where }: { where: { enabled: boolean; audience: { in: string[] } } }) =>
      links
        .filter((l) => l.enabled === where.enabled && where.audience.in.includes(l.audience))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)),
    ),
  },
  workerProfileRef: {
    findUnique: vi.fn(async ({ where }: { where: { userId: string } }) => (profiles.includes(where.userId) ? { userId: where.userId } : null)),
  },
} as unknown as NavDb;

const flagsOff: NavFlags = { SUBSCRIPTION_REQUIRED: false };
const log = vi.fn();

function nav(userId: string, opts: { flags?: NavFlags; current?: string } = {}) {
  return resolveNav(fakeDb, userId, { flags: opts.flags ?? flagsOff, currentRestaurantId: opts.current, log });
}

const summary = (groups: NavGroup[]) => groups.map((g) => [g.label, g.items.map((i) => i.href)]);
const allHrefs = (groups: NavGroup[]) => groups.flatMap((g) => g.items.map((i) => i.href));

beforeEach(() => {
  memberships = [];
  restaurants = { r1: 'La Placita', r2: 'El Batey', r3: 'Ajeno' };
  links = DEFAULT_LINKS.map((l) => ({ ...l }));
  profiles = [];
  log.mockReset();
  resetNavWarnings();
});

describe('navFor (T1206)', () => {
  it('owner only: general + one restaurant group; no worker links', async () => {
    memberships = [{ userId: 'o', restaurantId: 'r1', role: 'OWNER', status: 'ACTIVE' }];
    expect(summary(await nav('o'))).toEqual([
      [null, ['/restaurants']],
      ['Mi restaurante: La Placita', ['/schedule/r1', '/team/r1', '/schedule/r1/gaps']],
    ]);
  });

  it('employee only: "Mi trabajo" with staff and worker links, each href once', async () => {
    memberships = [{ userId: 'e', restaurantId: 'r1', role: 'STAFF', status: 'ACTIVE' }];
    expect(summary(await nav('e'))).toEqual([
      [null, ['/restaurants']],
      ['Mi trabajo', ['/me/shifts', '/for-you', '/me/hours']],
    ]);
  });

  it('worker only (no memberships): worker links, no employee-only or restaurant links', async () => {
    expect(summary(await nav('w'))).toEqual([
      [null, ['/restaurants']],
      ['Mi trabajo', ['/me/shifts', '/for-you']],
    ]);
  });

  it('both: owner of one restaurant and staff elsewhere sees both groups', async () => {
    memberships = [
      { userId: 'b', restaurantId: 'r1', role: 'OWNER', status: 'ACTIVE' },
      { userId: 'b', restaurantId: 'r2', role: 'STAFF', status: 'ACTIVE' },
    ];
    const groups = await nav('b');
    expect(groups.map((g) => g.kind)).toEqual(['general', 'restaurant', 'work']);
    expect(groups[1]?.restaurantId).toBe('r1');
    expect(groups[2]?.items.map((i) => i.href)).toEqual(['/me/shifts', '/me/hours']); // EMPLOYEE, not WORKER
    expect(allHrefs(groups).some((h) => h.includes('r2'))).toBe(false); // staff restaurant: no owner links
  });

  it('an owner with a worker profile (worker_profile_ref, T1208) also gets worker links; without one, none', async () => {
    memberships = [{ userId: 'o', restaurantId: 'r1', role: 'OWNER', status: 'ACTIVE' }];
    expect(allHrefs(await nav('o'))).not.toContain('/for-you');
    profiles = ['o'];
    const groups = await nav('o');
    expect(groups.map((g) => g.kind)).toEqual(['general', 'restaurant', 'work']);
    expect(groups[2]?.items.map((i) => i.href)).toEqual(['/me/shifts', '/for-you']);
  });

  it('a user with no memberships is a worker with or without a profile (reaches Mi perfil to create one)', async () => {
    const without = summary(await nav('w'));
    profiles = ['w'];
    expect(summary(await nav('w'))).toEqual(without);
    expect(allHrefs(await nav('w'))).toContain('/for-you');
  });

  it('manager: owner links except owner-only pages (team, billing)', async () => {
    memberships = [{ userId: 'm', restaurantId: 'r1', role: 'MANAGER', status: 'ACTIVE' }];
    const groups = await nav('m', { flags: { SUBSCRIPTION_REQUIRED: true } });
    expect(summary(groups)).toEqual([
      [null, ['/restaurants']],
      ['Mi restaurante: La Placita', ['/schedule/r1', '/schedule/r1/gaps']],
    ]);
  });

  it('an ended membership sees nothing of that restaurant', async () => {
    memberships = [
      { userId: 'x', restaurantId: 'r1', role: 'OWNER', status: 'ENDED' },
      { userId: 'x', restaurantId: 'r2', role: 'STAFF', status: 'ENDED' },
      { userId: 'x', restaurantId: 'r3', role: 'MANAGER', status: 'INVITED' },
    ];
    const groups = await nav('x');
    expect(groups.some((g) => g.kind === 'restaurant')).toBe(false);
    expect(allHrefs(groups).some((h) => /r[123]/.test(h))).toBe(false);
    expect(allHrefs(groups)).not.toContain('/me/hours'); // not an employee either
  });

  it('flag off hides Facturación; flag on shows it to owners', async () => {
    memberships = [{ userId: 'o', restaurantId: 'r1', role: 'OWNER', status: 'ACTIVE' }];
    expect(allHrefs(await nav('o'))).not.toContain('/billing');
    expect(allHrefs(await nav('o', { flags: { SUBSCRIPTION_REQUIRED: true } }))).toContain('/billing');
    expect(allHrefs(await nav('w', { flags: { SUBSCRIPTION_REQUIRED: true } }))).not.toContain('/billing');
  });

  it("{restaurantId} is never filled with someone else's restaurant, even when the URL names it", async () => {
    memberships = [
      { userId: 'o', restaurantId: 'r1', role: 'OWNER', status: 'ACTIVE' },
      { userId: 'other', restaurantId: 'r3', role: 'OWNER', status: 'ACTIVE' },
    ];
    const groups = await nav('o', { current: 'r3' });
    expect(allHrefs(groups).filter((h) => h.startsWith('/schedule') || h.startsWith('/team'))).toEqual([
      '/schedule/r1',
      '/team/r1',
      '/schedule/r1/gaps',
    ]);
    expect(allHrefs(groups).join(' ')).not.toContain('r3');
  });

  it('several restaurants: grouped under each name; the current one (if theirs) narrows to it', async () => {
    memberships = [
      { userId: 'o', restaurantId: 'r1', role: 'OWNER', status: 'ACTIVE' },
      { userId: 'o', restaurantId: 'r2', role: 'MANAGER', status: 'ACTIVE' },
    ];
    const all = await nav('o');
    expect(all.filter((g) => g.kind === 'restaurant').map((g) => g.label)).toEqual([
      'Mi restaurante: El Batey',
      'Mi restaurante: La Placita',
    ]);
    const current = await nav('o', { current: 'r2' });
    expect(current.filter((g) => g.kind === 'restaurant').map((g) => g.restaurantId)).toEqual(['r2']);
  });

  it('drops rows with an unknown label key, icon, flag or a non-internal href, logging each once', async () => {
    links.push(
      link({ id: 'bad-key', audience: 'ANY', labelKey: 'nav.links.nope', href: '/x', icon: 'Store', sortOrder: 1 }),
      link({ id: 'bad-icon', audience: 'ANY', labelKey: 'nav.links.calendar', href: '/y', icon: 'Skull', sortOrder: 2 }),
      link({ id: 'bad-flag', audience: 'ANY', labelKey: 'nav.links.calendar', href: '/z', icon: 'Store', sortOrder: 3, featureFlag: 'NOPE' }),
      link({ id: 'bad-href', audience: 'ANY', labelKey: 'nav.links.calendar', href: '//evil.example', icon: 'Store', sortOrder: 4 }),
      link({ id: 'off', audience: 'ANY', labelKey: 'nav.links.calendar', href: '/off', icon: 'Store', sortOrder: 5, enabled: false }),
    );
    const groups = await nav('w');
    expect(allHrefs(groups)).toEqual(['/restaurants', '/me/shifts', '/for-you']);
    await nav('w');
    expect(log).toHaveBeenCalledTimes(4);
    expect(log.mock.calls.map(([m]) => m).join('\n')).toMatch(/bad-key[\s\S]*bad-icon[\s\S]*bad-flag[\s\S]*bad-href/);
  });
});

describe('nav helpers', () => {
  it('labelFor resolves string leaves only', () => {
    expect(labelFor('nav.links.schedule')).toBe('Horario');
    expect(labelFor('nav.links')).toBeNull();
    expect(labelFor('nav.links.toString')).toBeNull();
    expect(labelFor('nope')).toBeNull();
  });

  it('isInternalHref accepts paths and rejects external or protocol-relative links', () => {
    expect(isInternalHref('/me/shifts')).toBe(true);
    for (const bad of ['//evil.example', 'https://evil.example', '/\\evil', 'javascript:alert(1)', '/x?u=http://y']) {
      expect(isInternalHref(bad)).toBe(false);
    }
  });
});
