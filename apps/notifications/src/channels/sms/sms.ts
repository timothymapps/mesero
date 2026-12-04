// The SMS channel (T702). Reachable when the kill switch is on, a number is on file, the user has not replied
// STOP, and today's SMS count is under the per-user cap. "Today" is the Puerto Rico calendar day (UTC-4 all year,
// Puerto Rico does not observe DST). The count is the user's SMS deliveries SENT (sent_at) since that midnight —
// not created, since reminders and quiet-hour messages are created long before they go out. Two sends racing at
// the cap can both go out (approximate under concurrency).
import type { Channel } from '../channel';
import type { Message } from '../../domain/templates';
import type { PrismaClient } from '../../generated/prisma/client';
import type { SmsSender } from './sender';

export const SMS_MAX_LENGTH = 320;
export const STOP_SUFFIX = ' Responde STOP para no recibir más.';
const PR_OFFSET = '-04:00';

export interface SmsChannelDeps {
  prisma: PrismaClient;
  sender: SmsSender;
  /** The kill switch (FEATURE_SMS_NOTIFICATIONS). Off means nothing is sent, whatever else is configured. */
  enabled: boolean;
  dailyCapPerUser: number;
  /** The web app's public URL (CORE_URL), for the link in the text; empty means no link. */
  appUrl: string;
  now?: () => Date;
}

/** Midnight at the start of the Puerto Rico calendar day containing `at`. */
export function startOfDayInPuertoRico(at: Date): Date {
  const ymd = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Puerto_Rico',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
  return new Date(`${ymd}T00:00:00${PR_OFFSET}`);
}

/** The text sent: "Title: body https://app/path" plus the STOP hint when the whole thing still fits. */
export function smsText(message: Message, appUrl: string): string {
  // The link points at the web app; without its URL configured, the text goes without a link.
  const link = appUrl ? ` ${appUrl.replace(/\/$/, '')}${message.url}` : '';
  const base = `${message.title}: ${message.body}${link}`.trim();
  const withStop = base + STOP_SUFFIX;
  if (withStop.length <= SMS_MAX_LENGTH) return withStop;
  return base.slice(0, SMS_MAX_LENGTH).trimEnd();
}

export class SmsChannel implements Channel {
  readonly name = 'SMS' as const;
  private readonly now: () => Date;

  constructor(private readonly deps: SmsChannelDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  /** SMS the user got today (deliveries sent since the Puerto Rico midnight). */
  async sentToday(userId: string): Promise<number> {
    return this.deps.prisma.delivery.count({
      where: {
        userId,
        channel: 'SMS',
        status: 'SENT',
        sentAt: { gte: startOfDayInPuertoRico(this.now()) },
      },
    });
  }

  async available(userId: string): Promise<boolean> {
    if (!this.deps.enabled) return false;
    const contact = await this.deps.prisma.smsContact.findUnique({ where: { userId }, select: { optedOut: true } });
    if (!contact || contact.optedOut) return false;
    return (await this.sentToday(userId)) < this.deps.dailyCapPerUser;
  }

  async send(userId: string, message: Message) {
    if (!this.deps.enabled) return { ok: false as const, retryable: false, error: 'SMS_DISABLED' };
    if ((await this.sentToday(userId)) >= this.deps.dailyCapPerUser) {
      return { ok: false as const, retryable: false, error: 'SMS_CAP' };
    }
    const contact = await this.deps.prisma.smsContact.findUnique({
      where: { userId },
      select: { phoneE164: true, optedOut: true },
    });
    if (!contact || contact.optedOut) return { ok: false as const, retryable: false, error: 'NO_CONTACT' };

    const result = await this.deps.sender.send(contact.phoneE164, smsText(message, this.deps.appUrl));
    if (result.ok) return { ok: true as const };
    if (result.code === 'OPTED_OUT') {
      // The provider says the number unsubscribed: stop texting it until the user opts back in.
      await this.deps.prisma.smsContact.updateMany({ where: { userId }, data: { optedOut: true } });
      // eslint-disable-next-line no-console -- outcome code and userId only; never the number
      console.log('[sms] provider reported opt-out', { userId });
    }
    return { ok: false as const, retryable: result.retryable, error: result.code };
  }
}
