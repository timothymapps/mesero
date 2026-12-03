import { maskPhone } from './phone';

/** Sends sign-in codes. Twilio Verify generates and checks its own codes, so it also implements verify. */
export interface SmsSender {
  readonly name: 'console' | 'twilio';
  sendCode(phoneE164: string, code: string): Promise<void>;
  /** When present, replaces Better Auth's own code check. */
  verifyCode?(phoneE164: string, code: string): Promise<boolean>;
}

/** Development sender: prints the code to the server console. Refuses to run in production. */
export class ConsoleSender implements SmsSender {
  readonly name = 'console' as const;
  constructor(private readonly nodeEnv: string | undefined) {}

  async sendCode(phoneE164: string, code: string): Promise<void> {
    if (this.nodeEnv === 'production') {
      throw new Error('ConsoleSender cannot be used in production (set SMS_PROVIDER=twilio)');
    }
    console.warn(`[dev-sms] código para ${maskPhone(phoneE164)}: ${code}`);
  }
}

export class SmsProviderError extends Error {
  constructor(readonly status: number) {
    super(`SMS provider request failed with status ${status}`);
    this.name = 'SmsProviderError';
  }
}

/** Twilio Verify over REST (no SDK). Credentials come from @mesero/env; never logged. */
export class TwilioVerifySender implements SmsSender {
  readonly name = 'twilio' as const;
  private readonly auth: string;

  constructor(
    private readonly opts: {
      accountSid: string;
      authToken: string;
      verifyServiceSid: string;
      fetch?: typeof fetch;
      baseUrl?: string;
    },
  ) {
    this.auth = `Basic ${Buffer.from(`${opts.accountSid}:${opts.authToken}`).toString('base64')}`;
  }

  private post(path: string, body: Record<string, string>) {
    const f = this.opts.fetch ?? fetch;
    const base = this.opts.baseUrl ?? 'https://verify.twilio.com';
    return f(`${base}/v2/Services/${encodeURIComponent(this.opts.verifyServiceSid)}/${path}`, {
      method: 'POST',
      headers: { authorization: this.auth, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
    });
  }

  async sendCode(phoneE164: string): Promise<void> {
    // Twilio Verify generates the code; Better Auth's code is ignored.
    const res = await this.post('Verifications', { To: phoneE164, Channel: 'sms', Locale: 'es' });
    if (!res.ok) throw new SmsProviderError(res.status);
  }

  async verifyCode(phoneE164: string, code: string): Promise<boolean> {
    if (!/^\d{4,10}$/.test(code)) return false;
    const res = await this.post('VerificationCheck', { To: phoneE164, Code: code });
    if (res.status === 404) return false; // expired / max attempts / already approved
    if (!res.ok) throw new SmsProviderError(res.status);
    const data = (await res.json()) as { status?: string };
    return data.status === 'approved';
  }
}
