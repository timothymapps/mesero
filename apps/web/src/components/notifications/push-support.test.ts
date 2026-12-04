import { describe, expect, it } from 'vitest';
import { pushSupport, urlBase64ToUint8Array, type SupportInputs } from './push-support';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15';

const base: SupportInputs = {
  hasServiceWorker: true,
  hasPushManager: true,
  hasNotification: true,
  userAgent: CHROME,
  touchPoints: 0,
  standalone: undefined,
};

describe('pushSupport', () => {
  it('a desktop browser with the APIs is supported', () => {
    expect(pushSupport(base)).toBe('supported');
  });

  it('a browser without the APIs is unsupported', () => {
    expect(pushSupport({ ...base, hasPushManager: false })).toBe('unsupported');
    expect(pushSupport({ ...base, hasServiceWorker: false })).toBe('unsupported');
  });

  it('iPhone Safari outside the home-screen app is told to install first', () => {
    expect(pushSupport({ ...base, userAgent: IPHONE, standalone: false })).toBe('ios-not-installed');
    expect(pushSupport({ ...base, userAgent: IPHONE, standalone: undefined })).toBe('ios-not-installed');
  });

  it('iPhone running as the installed app is supported', () => {
    expect(pushSupport({ ...base, userAgent: IPHONE, standalone: true })).toBe('supported');
  });

  it('iPadOS (Mac user agent with touch) counts as iOS', () => {
    expect(pushSupport({ ...base, userAgent: IPAD_DESKTOP_UA, touchPoints: 5 })).toBe('ios-not-installed');
    expect(pushSupport({ ...base, userAgent: IPAD_DESKTOP_UA, touchPoints: 0 })).toBe('supported');
  });
});

describe('urlBase64ToUint8Array', () => {
  it('decodes a base64url key', () => {
    // [0xfb, 0xff] is "-_8" in base64url (+/ and = padding removed).
    expect(Array.from(urlBase64ToUint8Array('-_8'))).toEqual([0xfb, 0xff]);
  });
});
