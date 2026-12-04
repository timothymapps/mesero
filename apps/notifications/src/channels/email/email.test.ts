// Email channel (T702): the console sender, the unreachable default, and a send through an injected address.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '../../domain/templates';
import { ConsoleEmailSender, EmailChannel, type EmailSender } from './email';

const MSG: Message = { template: 'shift.cancelled', title: 'Turno cancelado', body: 'Se canceló tu turno.', url: '/me/shifts', urgent: true };
const ADDRESS = 'worker@example.test';

class RecordingSender implements EmailSender {
  sent: { to: string; subject: string; text: string }[] = [];
  async send(to: string, subject: string, text: string) {
    this.sent.push({ to, subject, text });
    return { ok: true as const };
  }
}

describe('EmailChannel', () => {
  it('is never available (no addresses yet) and refuses to send without one', async () => {
    const ch = new EmailChannel({ sender: new RecordingSender(), appUrl: 'https://app.mesero.test' });
    expect(ch.name).toBe('EMAIL');
    expect(await ch.available()).toBe(false);
    expect(await ch.send('u1', MSG)).toEqual({ ok: false, retryable: false, error: 'NO_ADDRESS' });
  });

  it('sends through the sender when an address resolver is given', async () => {
    const sender = new RecordingSender();
    const ch = new EmailChannel({ sender, appUrl: 'https://app.mesero.test/', addressOf: async () => ADDRESS });
    expect(await ch.send('u1', MSG)).toEqual({ ok: true });
    expect(sender.sent).toEqual([
      { to: ADDRESS, subject: MSG.title, text: `${MSG.body}\n\nhttps://app.mesero.test/me/shifts` },
    ]);
  });

  it('passes a provider failure through as retryable and a code', async () => {
    const failing: EmailSender = { send: async () => ({ ok: false, retryable: true, code: 'PROVIDER_503' }) };
    const ch = new EmailChannel({ sender: failing, appUrl: 'https://x.test', addressOf: async () => ADDRESS });
    expect(await ch.send('u1', MSG)).toEqual({ ok: false, retryable: true, error: 'PROVIDER_503' });
  });
});

describe('ConsoleEmailSender', () => {
  afterEach(() => vi.restoreAllMocks());

  it('succeeds and never logs the address', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(' '));
    });
    expect(await new ConsoleEmailSender().send(ADDRESS, MSG.title, 'text')).toEqual({ ok: true });
    const logged = lines.join('\n');
    expect(logged).toContain('[email] console send');
    expect(logged).not.toContain(ADDRESS);
    expect(logged).not.toContain('worker');
  });
});
