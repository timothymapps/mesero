// T212: nobody reaches a signed-in area without accepting the current terms.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../generated/prisma/client';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../test/core-test-db';
import { consentCookie, TERMS_CONSENT_COOKIE, TERMS_VERSION } from '../constants/legal';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  cookie: undefined as string | undefined,
  session: null as null | { id: string; name: string; phoneVerified: boolean; isPlatformAdmin: boolean },
}));
class Redirect extends Error {
  constructor(readonly to: string) {
    super(`redirect:${to}`);
  }
}
vi.mock('server-only', () => ({}));
vi.mock(import('lib/db'), async (orig) => ({ ...(await orig()), db: () => state.prisma }));
vi.mock('lib/session', () => ({ getSession: async () => state.session }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (n: string) => (n === TERMS_CONSENT_COOKIE && state.cookie ? { value: state.cookie } : undefined) }),
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));

const { requireTermsAccepted } = await import('./terms');
const { recordTermsAcceptance } = await import('./terms-core');
const { acceptTermsAction } = await import('../actions/terms');

describe('consent cookie', () => {
  it('is scoped, short-lived and carries the current version', () => {
    expect(consentCookie()).toBe(`${TERMS_CONSENT_COOKIE}=${encodeURIComponent(TERMS_VERSION)}; Path=/; Max-Age=1800; SameSite=Lax`);
  });
});

const run = CORE_TEST_DB_URL ? describe : describe.skip;

run('terms gate (real Postgres)', () => {
  let t: CoreTestDb;
  let n = 0;
  let u: string;
  beforeAll(async () => {
    t = await createCoreTestDb();
    state.prisma = t.prisma;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    u = `u${++n}`;
    await t.prisma.user.create({ data: { id: u, name: u, email: `${u}@t.invalid` } });
    state.cookie = undefined;
    state.session = { id: u, name: u, phoneVerified: true, isPlatformAdmin: false };
  });
  const terms = () => t.prisma.user.findUniqueOrThrow({ where: { id: u }, select: { termsVersion: true, termsAcceptedAt: true } });

  it('T212_without_consent_the_user_is_sent_to_the_acceptance_page', async () => {
    await expect(requireTermsAccepted(u)).rejects.toMatchObject({ to: '/aceptar-terminos' });
    expect((await terms()).termsVersion).toBeNull();
  });

  it('T212_checkbox_consent_cookie_is_recorded_on_first_request', async () => {
    state.cookie = encodeURIComponent(TERMS_VERSION);
    await expect(requireTermsAccepted(u)).resolves.toBeUndefined();
    expect(await terms()).toMatchObject({ termsVersion: TERMS_VERSION });
    expect((await terms()).termsAcceptedAt).toBeInstanceOf(Date);
    state.cookie = undefined;
    await expect(requireTermsAccepted(u)).resolves.toBeUndefined(); // remembered
  });

  it('T212_a_cookie_for_an_old_or_forged_version_does_not_count', async () => {
    for (const v of ['2020-01-01', 'anything', '']) {
      state.cookie = v;
      await expect(requireTermsAccepted(u)).rejects.toMatchObject({ to: '/aceptar-terminos' });
    }
    expect((await terms()).termsVersion).toBeNull();
  });

  it('T212_a_version_bump_asks_again', async () => {
    await t.prisma.user.update({ where: { id: u }, data: { termsVersion: 'old-version', termsAcceptedAt: new Date() } });
    await expect(requireTermsAccepted(u)).rejects.toMatchObject({ to: '/aceptar-terminos' });
  });

  it('recordTermsAcceptance refuses non-current versions', async () => {
    expect(await recordTermsAcceptance(t.prisma, u, 'old')).toBe(false);
    expect(await recordTermsAcceptance(t.prisma, u, TERMS_VERSION)).toBe(true);
  });

  describe('acceptTermsAction', () => {
    it('requires the box to be ticked and the current version', async () => {
      expect(await acceptTermsAction({ accepted: false, version: TERMS_VERSION })).toEqual({ ok: false, code: 'NOT_ACCEPTED' });
      expect(await acceptTermsAction({ accepted: 'true', version: TERMS_VERSION })).toEqual({ ok: false, code: 'NOT_ACCEPTED' });
      expect(await acceptTermsAction({ accepted: true, version: 'old' })).toEqual({ ok: false, code: 'STALE_VERSION' });
      expect((await terms()).termsVersion).toBeNull();
    });

    it('signed-out → UNAUTHENTICATED', async () => {
      state.session = null;
      expect(await acceptTermsAction({ accepted: true, version: TERMS_VERSION })).toEqual({ ok: false, code: 'UNAUTHENTICATED' });
    });

    it('records for the SESSION user and redirects to a safe next', async () => {
      await expect(acceptTermsAction({ accepted: true, version: TERMS_VERSION, next: '/team/r1' })).rejects.toMatchObject({ to: '/team/r1' });
      expect((await terms()).termsVersion).toBe(TERMS_VERSION);
      await expect(acceptTermsAction({ accepted: true, version: TERMS_VERSION, next: '//evil.com' })).rejects.toMatchObject({ to: '/restaurants' });
    });
  });
});
