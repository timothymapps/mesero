// T1206 against real Postgres: the nav_link migration (enums, CHECKs, default rows) and resolveNav reading it.
// T1208: the WORKER type comes from core.worker_profile_ref.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../../test/core-test-db';
import { isNavIcon } from '../../components/Layout/nav-icons';
import { labelFor, resolveNav } from './links';

const run = CORE_TEST_DB_URL ? describe : describe.skip;

let t: CoreTestDb;
let n = 0;
const uid = (p: string) => `${p}-${++n}`;

async function user() {
  const id = uid('u');
  await t.prisma.user.create({ data: { id, name: id, email: `${id}@test.invalid` } });
  return id;
}

async function restaurant(name: string) {
  const id = uid('r');
  await t.prisma.restaurant.create({ data: { id, name, slug: id, townCode: 'SAN_JUAN' } });
  return id;
}

async function member(userId: string, restaurantId: string, role: 'OWNER' | 'MANAGER' | 'STAFF', status: 'ACTIVE' | 'ENDED' = 'ACTIVE') {
  await t.prisma.membership.create({ data: { userId, restaurantId, role, status } });
}

const nav = (userId: string, subscriptionRequired = false) =>
  resolveNav(t.prisma, userId, { flags: { SUBSCRIPTION_REQUIRED: subscriptionRequired }, log: () => undefined });
const hrefs = (groups: Awaited<ReturnType<typeof nav>>) => groups.flatMap((g) => g.items.map((i) => i.href));

run('nav_link (real Postgres, T1206)', () => {
  beforeAll(async () => {
    t = await createCoreTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('the migration inserts default rows whose labels and icons all resolve', async () => {
    const rows = await t.prisma.navLink.findMany();
    expect(rows.length).toBeGreaterThanOrEqual(15);
    for (const row of rows) {
      expect(labelFor(row.labelKey), row.id).not.toBeNull();
      expect(isNavIcon(row.icon), row.id).toBe(true);
    }
    expect(rows.filter((r) => r.scope === 'RESTAURANT').every((r) => r.audience === 'OWNER')).toBe(true);
  });

  it('CHECKs refuse external hrefs, missing placeholders, free-text labels and non-owner restaurant links', async () => {
    const base = { audience: 'ANY' as const, labelKey: 'nav.links.calendar', icon: 'Calendar', sortOrder: 1 };
    const bad = [
      { ...base, id: uid('c'), href: '//evil.example' },
      { ...base, id: uid('c'), href: 'https://evil.example' },
      { ...base, id: uid('c'), href: '/x', labelKey: 'Texto libre' },
      { ...base, id: uid('c'), href: '/x/{restaurantId}' }, // placeholder on a GLOBAL row
      { ...base, id: uid('c'), href: '/x', scope: 'RESTAURANT' as const, audience: 'OWNER' as const }, // no placeholder
      { ...base, id: uid('c'), href: '/x/{restaurantId}', scope: 'RESTAURANT' as const }, // ANY per restaurant
      { ...base, id: uid('c'), href: '/x', ownerOnly: true },
    ];
    for (const data of bad) {
      await expect(t.prisma.navLink.create({ data }), data.href).rejects.toThrow();
    }
    await expect(t.prisma.navLink.create({ data: { ...base, id: uid('ok'), href: '/ok-path' } })).resolves.toBeTruthy();
    await t.prisma.navLink.deleteMany({ where: { href: '/ok-path' } });
  });

  it('E40 owner and employee each see only the sidebar links for their type, read from nav_link; restaurant links point only to restaurants they belong to', async () => {
    const owner = await user();
    const employee = await user();
    const placita = await restaurant('La Placita');
    const other = await restaurant('Ajeno');
    const ended = await restaurant('Cerrado');
    await member(owner, placita, 'OWNER');
    await member(owner, ended, 'OWNER', 'ENDED');
    await member(employee, placita, 'STAFF');
    await member(await user(), other, 'OWNER');

    const ownerNav = await nav(owner);
    expect(ownerNav.map((g) => g.label)).toEqual([null, 'Mi restaurante: La Placita']);
    expect(hrefs(ownerNav)).toEqual([
      '/restaurants',
      '/me/notifications',
      `/schedule/${placita}`,
      `/team/${placita}`,
      `/schedule/${placita}/gaps`,
      `/find-staff/${placita}`,
      `/payments/${placita}`,
      `/restaurants/${placita}/settings`,
    ]);
    expect(hrefs(ownerNav).join(' ')).not.toMatch(new RegExp(`${other}|${ended}`));
    expect(hrefs(ownerNav)).not.toContain('/me/shifts');

    const employeeNav = await nav(employee);
    expect(employeeNav.map((g) => g.label)).toEqual([null, 'Mi trabajo']);
    expect(hrefs(employeeNav)).toContain('/me/shifts');
    expect(hrefs(employeeNav)).toContain('/me/hours');
    expect(hrefs(employeeNav).some((h) => h.includes(placita))).toBe(false);

    // A new row is picked up without a deploy; disabling it hides it again.
    await t.prisma.navLink.create({
      data: { id: 'test-ratings', audience: 'WORKER', labelKey: 'nav.links.calendar', href: '/ratings', icon: 'Calendar', sortOrder: 300 },
    });
    expect(hrefs(await nav(employee))).toContain('/ratings');
    expect(hrefs(await nav(owner))).not.toContain('/ratings');
    await t.prisma.navLink.update({ where: { id: 'test-ratings' }, data: { enabled: false } });
    expect(hrefs(await nav(employee))).not.toContain('/ratings');
  });

  it('WORKER from worker_profile_ref (T1208): an owner with a profile sees worker links, one without does not', async () => {
    const withProfile = await user();
    const without = await user();
    const newcomer = await user();
    const r = await restaurant('Doble');
    await member(withProfile, r, 'OWNER');
    await member(without, r, 'MANAGER');
    await t.prisma.workerProfileRef.create({ data: { userId: withProfile, updatedAt: new Date() } });

    const ownerNav = await nav(withProfile);
    expect(ownerNav.map((g) => g.kind)).toEqual(['general', 'restaurant', 'work']);
    expect(hrefs(ownerNav)).toContain('/for-you');
    expect(hrefs(await nav(without))).not.toContain('/for-you');
    // No membership and no profile yet: still a worker, so Mi perfil is reachable to create one.
    expect(hrefs(await nav(newcomer))).toContain('/for-you');
  });

  it('Facturación only for owners and only while SUBSCRIPTION_REQUIRED is on', async () => {
    const owner = await user();
    const manager = await user();
    const r = await restaurant('Billing');
    await member(owner, r, 'OWNER');
    await member(manager, r, 'MANAGER');
    expect(hrefs(await nav(owner))).not.toContain('/billing');
    expect(hrefs(await nav(owner, true))).toContain('/billing');
    expect(hrefs(await nav(manager, true))).not.toContain('/billing');
    expect(hrefs(await nav(manager))).not.toContain(`/team/${r}`);
  });
});
