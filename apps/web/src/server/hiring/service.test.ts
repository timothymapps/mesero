import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../../test/core-test-db';
import { canRevealPhone } from '../authz/core';
import { newInviteToken } from '../invites/token';
import { acceptInvite, confirmInvitedMembership, purgeInvites, transitionMembership } from './service';

const run = CORE_TEST_DB_URL ? describe : describe.skip;
const OFF = { subscriptionRequired: false };
const ON = { subscriptionRequired: true };
const DAY = 86_400_000;

let t: CoreTestDb;
let n = 0;
const uid = (p: string) => `${p}-${++n}`;

async function user(verified = true) {
  const id = uid('u');
  await t.prisma.user.create({
    data: {
      id,
      name: `Name ${id}`,
      email: `${id}@t.invalid`,
      phoneNumber: `+1787555${String(n).padStart(4, '0')}`,
      phoneNumberVerified: verified,
    },
  });
  return id;
}
async function restaurant() {
  const id = uid('r');
  await t.prisma.restaurant.create({ data: { id, name: id, slug: id, townCode: 'CAGUAS' } });
  return id;
}
type St = 'INVITED' | 'PENDING' | 'ACTIVE' | 'ENDED' | 'REJECTED';
const member = (userId: string, restaurantId: string, role: 'OWNER' | 'MANAGER' | 'STAFF', status: St) =>
  t.prisma.membership.create({ data: { userId, restaurantId, role, status } });
const events = (aggregateId?: string) =>
  t.prisma.outboxEvent.findMany({ where: aggregateId ? { aggregateId } : {}, orderBy: { seq: 'asc' } });

async function invite(restaurantId: string, createdBy: string, over: Record<string, unknown> = {}) {
  const { token, tokenHash } = newInviteToken();
  const inv = await t.prisma.invite.create({
    data: { restaurantId, tokenHash, createdByUserId: createdBy, expiresAt: new Date(Date.now() + 7 * DAY), ...over },
  });
  return { token, inv };
}

run('hiring service (real Postgres)', () => {
  beforeAll(async () => {
    t = await createCoreTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });

  let owner: string;
  let r: string;
  beforeEach(async () => {
    owner = await user();
    r = await restaurant();
    await member(owner, r, 'OWNER', 'ACTIVE');
  });

  describe('owner transitions', () => {
    it('hire PENDING → ACTIVE: grant, hiredAt, version, events activated + grant.created; phone revealable', async () => {
      const w = await user();
      const m = await member(w, r, 'STAFF', 'PENDING');
      const out = await transitionMembership(t.prisma, owner, m.id, 'ACTIVE', OFF);
      expect(out).toMatchObject({ status: 'ACTIVE', version: 2 });
      expect(out.hiredAt).toBeInstanceOf(Date);
      const grants = await t.prisma.contactGrant.findMany({ where: { sourceId: m.id } });
      expect(grants).toHaveLength(1);
      expect(grants[0]).toMatchObject({ reason: 'HIRE', workerUserId: w, revokedAt: null });
      expect((await events(m.id)).map((e) => e.type)).toEqual(['core.membership.activated']);
      const [act] = await events(m.id);
      expect(act!.payload).toMatchObject({ membershipId: m.id, userId: w, restaurantId: r, displayName: `Name ${w}` });
      expect(JSON.stringify(act!.payload)).not.toContain('+1787');
      expect((await events(grants[0]!.id)).map((e) => e.type)).toEqual(['core.contact_grant.created']);
      expect((await canRevealPhone(t.prisma, owner, r, w)).ok).toBe(true);
    });

    it('end ACTIVE → ENDED revokes the grant and emits ended + grant.revoked; phone no longer revealable', async () => {
      const w = await user();
      const m = await member(w, r, 'STAFF', 'PENDING');
      await transitionMembership(t.prisma, owner, m.id, 'ACTIVE', OFF);
      const ended = await transitionMembership(t.prisma, owner, m.id, 'ENDED', OFF);
      expect(ended).toMatchObject({ status: 'ENDED', version: 3 });
      const g = await t.prisma.contactGrant.findFirstOrThrow({ where: { sourceId: m.id } });
      expect(g.revokedAt).toBeInstanceOf(Date);
      expect((await events(m.id)).map((e) => e.type)).toEqual(['core.membership.activated', 'core.membership.ended']);
      expect((await events(g.id)).map((e) => e.type)).toEqual(['core.contact_grant.created', 'core.contact_grant.revoked']);
      expect((await canRevealPhone(t.prisma, owner, r, w)).ok).toBe(false);
    });

    it('rehire ENDED → ACTIVE creates a fresh grant', async () => {
      const w = await user();
      const m = await member(w, r, 'STAFF', 'ENDED');
      await transitionMembership(t.prisma, owner, m.id, 'ACTIVE', OFF);
      expect(await t.prisma.contactGrant.count({ where: { sourceId: m.id, revokedAt: null } })).toBe(1);
    });

    it('reject PENDING → REJECTED: no grant, no events', async () => {
      const w = await user();
      const m = await member(w, r, 'STAFF', 'PENDING');
      await expect(transitionMembership(t.prisma, owner, m.id, 'REJECTED', OFF)).resolves.toMatchObject({ status: 'REJECTED' });
      expect(await t.prisma.contactGrant.count({ where: { sourceId: m.id } })).toBe(0);
      expect(await events(m.id)).toHaveLength(0);
    });

    it.each([
      ['INVITED', 'ACTIVE'],
      ['INVITED', 'REJECTED'],
      ['INVITED', 'ENDED'],
      ['PENDING', 'ENDED'],
      ['ACTIVE', 'ACTIVE'],
      ['ACTIVE', 'REJECTED'],
      ['ENDED', 'ENDED'],
      ['ENDED', 'REJECTED'],
      ['REJECTED', 'ACTIVE'],
      ['REJECTED', 'ENDED'],
      ['REJECTED', 'REJECTED'],
    ] as const)('illegal %s → %s is INVALID_TRANSITION and changes nothing', async (from, to) => {
      const w = await user();
      const m = await member(w, r, 'STAFF', from);
      await expect(transitionMembership(t.prisma, owner, m.id, to, OFF)).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
      expect(await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({ status: from, version: 1 });
    });

    it.each(['MANAGER', 'STAFF'] as const)('%s cannot hire (FORBIDDEN)', async (role) => {
      const actor = await user();
      await member(actor, r, role, 'ACTIVE');
      const m = await member(await user(), r, 'STAFF', 'PENDING');
      await expect(transitionMembership(t.prisma, actor, m.id, 'ACTIVE', OFF)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it('owner of another restaurant cannot act (NOT_FOUND); unknown membership NOT_FOUND', async () => {
      const other = await user();
      await member(other, await restaurant(), 'OWNER', 'ACTIVE');
      const m = await member(await user(), r, 'STAFF', 'PENDING');
      await expect(transitionMembership(t.prisma, other, m.id, 'ACTIVE', OFF)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(transitionMembership(t.prisma, owner, 'nope', 'ACTIVE', OFF)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('an owner membership cannot be ended through hiring', async () => {
      const own = await t.prisma.membership.findFirstOrThrow({ where: { restaurantId: r, role: 'OWNER' } });
      await expect(transitionMembership(t.prisma, owner, own.id, 'ENDED', OFF)).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
    });

    it('unverified phone cannot be hired', async () => {
      const m = await member(await user(false), r, 'STAFF', 'PENDING');
      await expect(transitionMembership(t.prisma, owner, m.id, 'ACTIVE', OFF)).rejects.toMatchObject({ code: 'PHONE_NOT_VERIFIED' });
    });

    it('stale concurrent decision → one wins, the other CONFLICT or INVALID_TRANSITION', async () => {
      const m = await member(await user(), r, 'STAFF', 'PENDING');
      const results = await Promise.allSettled([
        transitionMembership(t.prisma, owner, m.id, 'ACTIVE', OFF),
        transitionMembership(t.prisma, owner, m.id, 'REJECTED', OFF),
      ]);
      expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
      const err = results.find((x) => x.status === 'rejected') as PromiseRejectedResult;
      expect(['CONFLICT', 'INVALID_TRANSITION']).toContain(err.reason.code);
    });
  });

  describe('seat limits (E28)', () => {
    it('flag OFF: no seat limit, even without a subscription', async () => {
      for (let i = 0; i < 3; i++) {
        const m = await member(await user(), r, 'STAFF', 'PENDING');
        await expect(transitionMembership(t.prisma, owner, m.id, 'ACTIVE', OFF)).resolves.toMatchObject({ status: 'ACTIVE' });
      }
    });

    it('flag ON without an entitled subscription: SEAT_LIMIT', async () => {
      const m = await member(await user(), r, 'STAFF', 'PENDING');
      await expect(transitionMembership(t.prisma, owner, m.id, 'ACTIVE', ON)).rejects.toMatchObject({ code: 'SEAT_LIMIT' });
      await t.prisma.subscription.create({
        data: { restaurantId: r, stripeSubscriptionId: uid('sub'), status: 'canceled', priceId: 'p', seatLimit: 5 },
      });
      await expect(transitionMembership(t.prisma, owner, m.id, 'ACTIVE', ON)).rejects.toMatchObject({ code: 'SEAT_LIMIT' });
    });

    it('flag ON: active subscription allows exactly seatLimit non-owner members', async () => {
      await t.prisma.subscription.create({
        data: { restaurantId: r, stripeSubscriptionId: uid('sub'), status: 'active', priceId: 'p', seatLimit: 2 },
      });
      const ms = await Promise.all([1, 2, 3].map(async () => member(await user(), r, 'STAFF', 'PENDING')));
      await transitionMembership(t.prisma, owner, ms[0]!.id, 'ACTIVE', ON);
      await transitionMembership(t.prisma, owner, ms[1]!.id, 'ACTIVE', ON);
      await expect(transitionMembership(t.prisma, owner, ms[2]!.id, 'ACTIVE', ON)).rejects.toMatchObject({ code: 'SEAT_LIMIT' });
      // Ending one frees a seat.
      await transitionMembership(t.prisma, owner, ms[0]!.id, 'ENDED', ON);
      await expect(transitionMembership(t.prisma, owner, ms[2]!.id, 'ACTIVE', ON)).resolves.toMatchObject({ status: 'ACTIVE' });
    });

    it('flag ON: concurrent hires cannot exceed the last seat', async () => {
      await t.prisma.subscription.create({
        data: { restaurantId: r, stripeSubscriptionId: uid('sub'), status: 'trialing', priceId: 'p', seatLimit: 1 },
      });
      const ms = await Promise.all([1, 2, 3].map(async () => member(await user(), r, 'STAFF', 'PENDING')));
      const results = await Promise.allSettled(ms.map((m) => transitionMembership(t.prisma, owner, m.id, 'ACTIVE', ON)));
      expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
      expect(await t.prisma.membership.count({ where: { restaurantId: r, status: 'ACTIVE', role: 'STAFF' } })).toBe(1);
    });
  });

  describe('invites', () => {
    it('new user redeems a link → PENDING membership with the invite role; invite single-use', async () => {
      const w = await user();
      const { token, inv } = await invite(r, owner, { role: 'MANAGER' });
      await expect(acceptInvite(t.prisma, w, token)).resolves.toMatchObject({ status: 'PENDING', role: 'MANAGER', userId: w });
      expect(await t.prisma.invite.findUniqueOrThrow({ where: { id: inv.id } })).toMatchObject({ status: 'ACCEPTED', acceptedByUserId: w });
      await expect(acceptInvite(t.prisma, await user(), token)).rejects.toMatchObject({ code: 'INVITE_INVALID' });
    });

    it('expired invite → INVITE_EXPIRED and marked EXPIRED', async () => {
      const { token, inv } = await invite(r, owner, { expiresAt: new Date(Date.now() - 1000) });
      await expect(acceptInvite(t.prisma, await user(), token)).rejects.toMatchObject({ code: 'INVITE_EXPIRED' });
      expect((await t.prisma.invite.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('EXPIRED');
    });

    it.each(['REVOKED', 'ACCEPTED', 'EXPIRED'] as const)('%s invite → INVITE_INVALID', async (status) => {
      const { token } = await invite(r, owner, { status });
      await expect(acceptInvite(t.prisma, await user(), token)).rejects.toMatchObject({ code: 'INVITE_INVALID' });
    });

    it.each([undefined, '', 'not-a-token', newInviteToken().token])('bad/unknown token %# → INVITE_INVALID', async (tok) => {
      await expect(acceptInvite(t.prisma, await user(), tok)).rejects.toMatchObject({ code: 'INVITE_INVALID' });
    });

    it('active member → ALREADY_MEMBER and the invite stays OPEN', async () => {
      const { token, inv } = await invite(r, owner);
      await expect(acceptInvite(t.prisma, owner, token)).rejects.toMatchObject({ code: 'ALREADY_MEMBER' });
      expect((await t.prisma.invite.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('OPEN');
    });

    it.each(['ENDED', 'REJECTED', 'INVITED'] as const)('%s member re-opens as PENDING via a new invite', async (from) => {
      const w = await user();
      const m = await member(w, r, 'STAFF', from);
      const { token } = await invite(r, owner);
      await expect(acceptInvite(t.prisma, w, token)).resolves.toMatchObject({ id: m.id, status: 'PENDING', version: 2 });
    });

    it('INVITED → PENDING by the member only', async () => {
      const w = await user();
      const m = await member(w, r, 'STAFF', 'INVITED');
      await expect(confirmInvitedMembership(t.prisma, owner, m.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(confirmInvitedMembership(t.prisma, w, m.id)).resolves.toMatchObject({ status: 'PENDING' });
      await expect(confirmInvitedMembership(t.prisma, w, m.id)).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
    });

    it('purge expires stale OPEN invites, deletes unusable ones, scrubs contact, keeps live and accepted', async () => {
      const r2 = await restaurant();
      const live = await invite(r2, owner, { contactEncrypted: 'enc' });
      const stale = await invite(r2, owner, { expiresAt: new Date(Date.now() - DAY), contactEncrypted: 'enc' });
      const revoked = await invite(r2, owner, { status: 'REVOKED', expiresAt: new Date(Date.now() - DAY) });
      const accepted = await invite(r2, owner, { status: 'ACCEPTED', contactEncrypted: 'enc' });
      const res = await purgeInvites(t.prisma);
      expect(res.expired).toBeGreaterThanOrEqual(1);
      const left = await t.prisma.invite.findMany({ where: { restaurantId: r2 } });
      const ids = left.map((i) => i.id).sort();
      expect(ids).toEqual([live.inv.id, accepted.inv.id].sort());
      expect(left.find((i) => i.id === live.inv.id)!.contactEncrypted).toBe('enc');
      expect(left.find((i) => i.id === accepted.inv.id)!.contactEncrypted).toBeNull();
      expect(ids).not.toContain(stale.inv.id);
      expect(ids).not.toContain(revoked.inv.id);
    });
  });
});
