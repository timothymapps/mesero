import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { nextCookies } from 'better-auth/next-js';
import { phoneNumber } from 'better-auth/plugins';
import { createLogger } from '@mesero/observability';
import { db } from 'lib/db';
import { env } from 'lib/env';
import { clientIp, decideOtpSend } from './otp-limits';
import { prismaOtpStore } from './otp-store';
import { isCanonicalPhone, maskPhone } from './phone';
import { ConsoleSender, TwilioVerifySender, type SmsSender } from './sms';
import { emitPhoneVerified } from '../../server/events/core-events';
import { outboxFor } from '../../server/events/outbox';

const log = createLogger({ service: 'web' });

/** Hook for bot protection on the send-code route (Vercel BotID). Injectable for tests. */
export type BotCheck = () => Promise<boolean>;

async function vercelBotCheck(): Promise<boolean> {
  const { checkBotId } = await import('botid/server');
  const { isBot } = await checkBotId();
  return isBot;
}

/** Placeholder domain for phone-only accounts; `.invalid` can never receive mail. */
export const phoneTempEmail = (e164: string) => `${e164.replace('+', '')}@phone.mesero.invalid`;

function createSmsSender(e: ReturnType<typeof env>): SmsSender {
  if (e.SMS_PROVIDER === 'twilio') {
    return new TwilioVerifySender({
      accountSid: e.TWILIO_ACCOUNT_SID!,
      authToken: e.TWILIO_AUTH_TOKEN!,
      verifyServiceSid: e.TWILIO_VERIFY_SERVICE_SID!,
    });
  }
  return new ConsoleSender(e.NODE_ENV);
}

export function createAuth(
  deps: { sms?: SmsSender; botCheck?: BotCheck; /** Defaults to on everywhere except NODE_ENV=test. */ rateLimit?: boolean } = {},
) {
  const e = env();
  const prisma = db();
  const sms = deps.sms ?? createSmsSender(e);
  const botCheck = deps.botCheck ?? (e.BOT_PROTECTION_ENABLED && e.VERCEL_ENV ? vercelBotCheck : async () => false);
  const otpStore = prismaOtpStore(prisma);
  const allowedCodes = e.OTP_ALLOWED_COUNTRY_CODES.split(',');

  return betterAuth({
    appName: 'MeseroPR',
    baseURL: e.BETTER_AUTH_URL,
    secret: e.BETTER_AUTH_SECRET,
    database: prismaAdapter(prisma, { provider: 'postgresql' }),
    telemetry: { enabled: false },
    socialProviders: {
      google: {
        clientId: e.GOOGLE_CLIENT_ID,
        clientSecret: e.GOOGLE_CLIENT_SECRET ?? '',
        prompt: 'select_account',
      },
    },
    account: {
      // Never merge accounts implicitly (e.g. by an email address); linking is an explicit, signed-in action.
      accountLinking: { enabled: true, disableImplicitLinking: true },
    },
    user: {
      additionalFields: {
        isPlatformAdmin: { type: 'boolean', defaultValue: false, input: false },
        // Set only by lib/terms.ts (never by the client).
        termsAcceptedAt: { type: 'date', required: false, input: false },
        termsVersion: { type: 'string', required: false, input: false },
      },
    },
    session: {
      // Signed cookie cache: most requests skip the session lookup; revocation takes effect within 5 min.
      cookieCache: { enabled: true, maxAge: 300 },
    },
    rateLimit: {
      enabled: deps.rateLimit ?? e.NODE_ENV !== 'test',
      storage: 'database',
      customRules: {
        '/phone-number/send-otp': { window: 60, max: 3 },
        '/phone-number/verify': { window: 60, max: 10 },
        '/sign-in/social': { window: 60, max: 20 },
      },
    },
    advanced: {
      ipAddress: { ipAddressHeaders: ['x-real-ip', 'x-forwarded-for'] },
    },
    plugins: [
      phoneNumber({
        otpLength: 6,
        expiresIn: 300,
        allowedAttempts: 3,
        phoneNumberValidator: (p) => isCanonicalPhone(p, allowedCodes),
        signUpOnVerification: {
          getTempEmail: phoneTempEmail,
          getTempName: () => 'Nuevo usuario',
        },
        sendOTP: async ({ phoneNumber: phone, code }, ctx) => {
          if (await botCheck()) {
            throw new APIError('FORBIDDEN', { message: 'No se pudo enviar el código.' });
          }
          const decision = await otpStore.checkAndRecord(
            { phoneE164: phone, ip: clientIp(ctx?.request?.headers ?? ctx?.headers), now: new Date() },
            (counts) =>
              decideOtpSend(counts, {
                perPhonePerHour: e.OTP_RATE_LIMIT_PER_PHONE_HOUR,
                perIpPerHour: e.OTP_RATE_LIMIT_PER_IP_HOUR,
                dailyAlarmThreshold: 500,
              }),
          );
          if (!decision.allowed) {
            log.warn({ event: 'otp.limited', reason: decision.reason, phone: maskPhone(phone) });
            throw new APIError('TOO_MANY_REQUESTS', { message: 'Demasiados intentos. Intenta más tarde.' });
          }
          if (decision.alarm) log.error({ event: 'sms.daily_volume_alarm' });
          await sms.sendCode(phone, code);
        },
        ...(sms.verifyCode ? { verifyOTP: ({ phoneNumber: phone, code }) => sms.verifyCode!(phone, code) } : {}),
        // Fires on every successful verification (sign-up, sign-in, number change). Best-effort: a failed
        // outbox write never blocks sign-in, and the next phone sign-in re-emits (consumers upsert by version).
        callbackOnVerification: async ({ phoneNumber: phone, user }) => {
          try {
            const prisma = db();
            await prisma.$transaction((tx) => emitPhoneVerified(outboxFor(prisma, tx), user.id, phone));
          } catch (err) {
            log.error({ event: 'core.user.phone_verified.enqueue_failed', userId: user.id, err });
          }
        },
      }),
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as unknown as { __auth?: Auth };

/** Process-wide instance, created on first use (never at import time, so builds need no secrets). */
export function getAuth(): Auth {
  globalForAuth.__auth ??= createAuth();
  return globalForAuth.__auth;
}
