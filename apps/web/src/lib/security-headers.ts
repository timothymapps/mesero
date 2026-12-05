// Response security headers for every web page and route (T901). Set in next.config.ts `headers()`, so pages stay
// statically renderable: no per-request nonce. That is why script-src keeps 'unsafe-inline' (Next's inline bootstrap
// scripts); the rest of the policy still blocks third-party script origins, framing, plugins and form hijacking.
// Origins: Stripe.js + its iframes (card form, 3-D Secure), per docs.stripe.com/security/guide (CSP); vercel.live only on previews (Vercel Toolbar).

export type HeaderEnv = { nodeEnv?: string; vercelEnv?: string };

export function contentSecurityPolicy({ nodeEnv, vercelEnv }: HeaderEnv): string {
  const dev = nodeEnv !== 'production';
  const toolbar = vercelEnv === 'preview' ? ['https://vercel.live'] : [];
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : []), 'https://js.stripe.com', 'https://*.js.stripe.com', ...toolbar],
    'style-src': ["'self'", "'unsafe-inline'", ...toolbar],
    'img-src': ["'self'", 'data:', 'blob:', 'https:'], // restaurant logos are owner-supplied https URLs
    'font-src': ["'self'", 'data:', ...toolbar],
    'connect-src': ["'self'", 'https://api.stripe.com', ...toolbar, ...(dev ? ['ws:'] : [])],
    'frame-src': ['https://js.stripe.com', 'https://*.js.stripe.com', 'https://hooks.stripe.com', ...toolbar],
    'worker-src': ["'self'"], // /sw.js (web push)
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  const parts = Object.entries(directives).map(([k, v]) => `${k} ${v.join(' ')}`);
  if (!dev) parts.push('upgrade-insecure-requests');
  return parts.join('; ');
}

export function securityHeaders(env: HeaderEnv): { key: string; value: string }[] {
  return [
    { key: 'Content-Security-Policy', value: contentSecurityPolicy(env) },
    { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    // geolocation=(self) (T1500): "Usar mi ubicación actual" on the restaurant form; no third-party frame may ask.
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self), browsing-topics=(), payment=(self "https://js.stripe.com")' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' }, // allow-popups: Stripe 3-D Secure / Connect
  ];
}
