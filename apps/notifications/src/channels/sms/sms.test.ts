// SMS channel on real Postgres (T702): the daily cap, the kill switch, opt-out, the provider's OPTED_OUT, the text
// rules, and the Puerto Rico day boundary.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '../../domain/templates';
import { createNotificationsTestDb, NOTIFICATIONS_TEST_DB_URL, type NotificationsTestDb } from '../../test/notifications-test-db';
import type { SmsSender, SmsSendResult } from './sender';
import { SMS_MAX_LENGTH, SmsChannel, smsText, startOfDayInPuertoRico, STOP_SUFFIX } from './sms';

const run = NOTIFICATIONS_TEST_DB_URL ? describe : describe.skip;
const U = '00000000-0000-4000-8000-0000000000f1';
const U2 = '00000000-0000-4000-8000-0000000000f2';
const PHONE = '+17875550123';
const APP = 'https://app.mesero.test';

const MSG: Message = {
  template: 'shift.assigned',
  title: 'Tienes un turno nuevo',
  body: 'Turno: sáb, 6 mar, 6:00 p. m.',
  url: '/me/shifts',
  urgent: false,
};

class FakeSender implements SmsSender {
  sent: { to: string; text: string }[] = [];
  next: SmsSendResult[] = [];
  async send(to: string, text: string): Promise<SmsSendResult> {
    this.sent.push({ to, text });
    return this.next.shift() ?? { ok: true };
  }
}

run('SmsChannel (real Postgres)', () => {
  let t: NotificationsTestDb;
  let sender: FakeSender;
  let now: Date;

  const channel = (over: Partial<{ enabled: boolean; dailyCapPerUser: number }> = {}) =>
    new SmsChannel({
      prisma: t.prisma,
      sender,
      enabled: over.enabled ?? true,
      dailyCapPerUser: over.dailyCapPerUser ?? 5,
      appUrl: APP,
      now: () => now,
    });

  /** A SENT SMS delivery for `userId` created at `at`. */
  const sentAt = (userId: string, at: Date) =>
    t.prisma.delivery.create({
      data: {
        userId,
        channel: 'SMS',
        status: 'SENT',
        eventId: randomUUID(),
        template: MSG.template,
        title: MSG.title,
        body: MSG.body,
        url: MSG.url,
        createdAt: at,
        sentAt: at,
      },
    });

  beforeAll(async () => {
    t = await createNotificationsTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.prisma.smsContact.deleteMany();
    await t.prisma.delivery.deleteMany();
    sender = new FakeSender();
    // Noon in Puerto Rico on a fixed day.
    now = new Date('2027-03-06T16:00:00.000Z');
    await t.prisma.smsContact.create({ data: { userId: U, phoneE164: PHONE } });
  });

  it('is available with a contact, and not without one, opted out, or with the switch off', async () => {
    expect(await channel().available(U)).toBe(true);
    expect(await channel().available(U2)).toBe(false);
    expect(await channel({ enabled: false }).available(U)).toBe(false);
    await t.prisma.smsContact.update({ where: { userId: U }, data: { optedOut: true } });
    expect(await channel().available(U)).toBe(false);
  });

  it('the daily cap: at the cap the channel is unavailable and send refuses without calling the provider', async () => {
    for (let i = 0; i < 2; i++) await sentAt(U, new Date(now.getTime() - 60_000 * (i + 1)));
    expect(await channel({ dailyCapPerUser: 3 }).available(U)).toBe(true);
    await sentAt(U, new Date(now.getTime() - 60_000 * 10));
    expect(await channel({ dailyCapPerUser: 3 }).available(U)).toBe(false);

    const r = await channel({ dailyCapPerUser: 3 }).send(U, MSG);
    expect(r).toEqual({ ok: false, retryable: false, error: 'SMS_CAP' });
    expect(sender.sent).toHaveLength(0);
  });

  it('counts only SENT SMS deliveries, and only this user', async () => {
    await t.prisma.delivery.create({
      data: { userId: U, channel: 'SMS', status: 'PENDING', eventId: randomUUID(), template: 'x', title: 'x', body: 'x', createdAt: now },
    });
    await t.prisma.delivery.create({
      data: { userId: U, channel: 'PUSH', status: 'SENT', eventId: randomUUID(), template: 'x', title: 'x', body: 'x', createdAt: now },
    });
    await sentAt(U2, now);
    expect(await channel({ dailyCapPerUser: 1 }).available(U)).toBe(true);
  });

  it('the kill switch is checked on send too, not only on available', async () => {
    const r = await channel({ enabled: false }).send(U, MSG);
    expect(r).toEqual({ ok: false, retryable: false, error: 'SMS_DISABLED' });
    expect(sender.sent).toHaveLength(0);
  });

  it('no contact or an opt-out is refused without calling the provider', async () => {
    expect(await channel().send(U2, MSG)).toEqual({ ok: false, retryable: false, error: 'NO_CONTACT' });
    await t.prisma.smsContact.update({ where: { userId: U }, data: { optedOut: true } });
    expect(await channel().send(U, MSG)).toEqual({ ok: false, retryable: false, error: 'NO_CONTACT' });
    expect(sender.sent).toHaveLength(0);
  });

  it('sends the text to the stored number and reports ok', async () => {
    expect(await channel().send(U, MSG)).toEqual({ ok: true });
    expect(sender.sent).toEqual([{ to: PHONE, text: `${MSG.title}: ${MSG.body} ${APP}${MSG.url} Responde STOP para no recibir más.` }]);
  });

  it('the provider reporting OPTED_OUT flips the flag, is not retryable, and blocks later sends', async () => {
    sender.next = [{ ok: false, retryable: false, code: 'OPTED_OUT' }];
    expect(await channel().send(U, MSG)).toEqual({ ok: false, retryable: false, error: 'OPTED_OUT' });
    expect((await t.prisma.smsContact.findUnique({ where: { userId: U } }))?.optedOut).toBe(true);
    expect(await channel().send(U, MSG)).toEqual({ ok: false, retryable: false, error: 'NO_CONTACT' });
  });

  it('other provider failures pass their retryable flag and code through', async () => {
    sender.next = [{ ok: false, retryable: true, code: 'PROVIDER_429' }];
    expect(await channel().send(U, MSG)).toEqual({ ok: false, retryable: true, error: 'PROVIDER_429' });
    expect((await t.prisma.smsContact.findUnique({ where: { userId: U } }))?.optedOut).toBe(false);
  });

  it('text: a short message gets the STOP hint; a long one is cut to 320 characters with no hint', () => {
    const short = smsText(MSG, APP);
    expect(short.endsWith(STOP_SUFFIX)).toBe(true);
    expect(short.length).toBeLessThanOrEqual(SMS_MAX_LENGTH);

    const long: Message = { ...MSG, body: 'x'.repeat(400) };
    const text = smsText(long, APP);
    expect(text.length).toBe(SMS_MAX_LENGTH);
    expect(text.endsWith(STOP_SUFFIX)).toBe(false);
    expect(text.startsWith(`${MSG.title}: xxx`)).toBe(true);
  });

  it('text: the STOP hint is added exactly when title, body, link and hint fit in 320 characters', () => {
    const base = `${MSG.title}: `;
    const fixed = `${APP}${MSG.url}`;
    const room = SMS_MAX_LENGTH - STOP_SUFFIX.length - base.length - 1 - fixed.length;
    const fits: Message = { ...MSG, body: 'y'.repeat(room) };
    expect(smsText(fits, APP).length).toBe(SMS_MAX_LENGTH);
    expect(smsText(fits, APP).endsWith(STOP_SUFFIX)).toBe(true);
    const over: Message = { ...MSG, body: 'y'.repeat(room + 1) };
    expect(smsText(over, APP).endsWith(STOP_SUFFIX)).toBe(false);
    // Without the hint the text is the base itself (shorter than 320 here), not padded or cut.
    expect(smsText(over, APP)).toBe(`${MSG.title}: ${over.body} ${APP}${MSG.url}`);
  });

  it('the cap counts when an SMS was sent, not when it was created (reminders are created days earlier)', async () => {
    const yesterday = new Date(now.getTime() - 24 * 3_600_000);
    await t.prisma.delivery.create({
      data: { userId: U, channel: 'SMS', status: 'SENT', eventId: randomUUID(), template: 'x', title: 'x', body: 'x', createdAt: yesterday, sentAt: now },
    });
    expect(await channel({ dailyCapPerUser: 1 }).available(U)).toBe(false);
  });

  it('without the web app URL the text has no link', () => {
    expect(smsText(MSG, '')).not.toContain('http');
    expect(smsText(MSG, '')).toContain(MSG.body);
  });

  it('the day boundary is Puerto Rico midnight (UTC-4): deliveries before it do not count', async () => {
    // 2027-03-06 00:00 PR is 04:00Z. One SMS at 03:59Z (the day before) and one at 04:01Z (today).
    expect(startOfDayInPuertoRico(new Date('2027-03-06T03:59:00.000Z')).toISOString()).toBe('2027-03-05T04:00:00.000Z');
    expect(startOfDayInPuertoRico(new Date('2027-03-06T04:00:00.000Z')).toISOString()).toBe('2027-03-06T04:00:00.000Z');

    await sentAt(U, new Date('2027-03-06T03:59:00.000Z'));
    now = new Date('2027-03-06T04:30:00.000Z'); // 00:30 on the 6th in Puerto Rico
    expect(await channel({ dailyCapPerUser: 1 }).available(U)).toBe(true);
    await sentAt(U, new Date('2027-03-06T04:01:00.000Z'));
    expect(await channel({ dailyCapPerUser: 1 }).available(U)).toBe(false);
  });

  it('nothing it logs or returns contains the number', async () => {
    const logs: string[] = [];
    const spies = ['log', 'warn', 'error'].map((k) =>
      vi.spyOn(console, k as 'log').mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(' '));
      }),
    );
    sender.next = [{ ok: false, retryable: false, code: 'OPTED_OUT' }];
    const r = await channel().send(U, MSG);
    spies.forEach((s) => s.mockRestore());
    expect(JSON.stringify(r)).not.toContain(PHONE);
    expect(logs.join('\n')).not.toContain(PHONE);
    expect(logs.join('\n')).not.toContain('7875550123');
  });
});
