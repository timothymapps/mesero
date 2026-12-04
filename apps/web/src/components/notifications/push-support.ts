// Browser support for Web Push (T701). Pure detection (testable) plus two small browser helpers.
export type PushSupport = 'supported' | 'unsupported' | 'ios-not-installed';

export interface SupportInputs {
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  userAgent: string;
  touchPoints: number;
  /** Safari's `navigator.standalone`: true only when running as an installed home-screen app. */
  standalone: boolean | undefined;
}

/**
 * iOS and iPadOS only deliver Web Push to a home-screen app, so a Safari tab is told to install first.
 * iPadOS reports a Mac user agent, hence the touch-point check.
 */
export function pushSupport(i: SupportInputs): PushSupport {
  const ios = /iPhone|iPad|iPod/.test(i.userAgent) || (/Macintosh/.test(i.userAgent) && i.touchPoints > 1);
  if (ios && i.standalone !== true) return 'ios-not-installed';
  if (!(i.hasServiceWorker && i.hasPushManager && i.hasNotification)) return 'unsupported';
  return 'supported';
}

/** Reads the current browser. Call only in an effect (client side). */
export function currentSupportInputs(): SupportInputs {
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    hasServiceWorker: 'serviceWorker' in navigator,
    hasPushManager: typeof window !== 'undefined' && 'PushManager' in window,
    hasNotification: typeof window !== 'undefined' && 'Notification' in window,
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints ?? 0,
    standalone: nav.standalone,
  };
}

/** The VAPID public key (base64url) as the bytes pushManager.subscribe expects. */
export function urlBase64ToUint8Array(base64url: string): Uint8Array {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '=');
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
