// SMS providers (T702). A sender knows nothing about users or caps: it takes a number and a text and reports
// whether the provider took it. Codes never contain the destination number, and nothing here logs it.

export type SmsSendResult = { ok: true } | { ok: false; retryable: boolean; code: string };

export interface SmsSender {
  send(to: string, text: string): Promise<SmsSendResult>;
}

/** Twilio error 21610: the recipient replied STOP (or the number is otherwise unsubscribed). */
const TWILIO_UNSUBSCRIBED = 21610;

/** Local development: prints that a message would have gone out, and only the last two digits of the number. */
export class ConsoleSmsSender implements SmsSender {
  async send(to: string, text: string): Promise<SmsSendResult> {
    // Intentional dev output: the masked number only, never the full destination.
    // eslint-disable-next-line no-console -- console provider is for local development
    console.log(`[sms] console send to ***${to.slice(-2)} (${text.length} chars)`);
    return { ok: true };
  }
}

export interface TwilioSmsSenderOptions {
  accountSid: string;
  authToken: string;
  messagingServiceSid: string;
  /** Injected in tests; defaults to the global fetch. */
  fetch?: typeof fetch;
}

/** Sends through the Twilio Messages API with a Messaging Service (plain fetch, no SDK). */
export class TwilioSmsSender implements SmsSender {
  private readonly doFetch: typeof fetch;

  constructor(private readonly opts: TwilioSmsSenderOptions) {
    this.doFetch = opts.fetch ?? ((input, init) => fetch(input, init));
  }

  async send(to: string, text: string): Promise<SmsSendResult> {
    const { accountSid, authToken, messagingServiceSid } = this.opts;
    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
    const form = new URLSearchParams({ To: to, Body: text, MessagingServiceSid: messagingServiceSid });
    let res: Response;
    try {
      res = await this.doFetch(url, {
        method: 'POST',
        headers: {
          authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
    } catch {
      // No response at all: the request may not have reached Twilio, so try again later.
      return { ok: false, retryable: true, code: 'NETWORK' };
    }
    if (res.ok) return { ok: true };
    if (res.status === 429 || res.status >= 500) {
      return { ok: false, retryable: true, code: `PROVIDER_${res.status}` };
    }
    // Only the numeric error code is read; the message text can echo the destination.
    const twilioCode = await res
      .json()
      .then((b: { code?: unknown }) => b?.code)
      .catch(() => undefined);
    if (twilioCode === TWILIO_UNSUBSCRIBED) return { ok: false, retryable: false, code: 'OPTED_OUT' };
    return { ok: false, retryable: false, code: `PROVIDER_${res.status}` };
  }
}
