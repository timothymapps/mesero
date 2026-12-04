import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, securityHeaders } from './security-headers';

const directive = (csp: string, name: string) => csp.split('; ').find((d) => d.startsWith(`${name} `)) ?? '';

describe('security headers (T901)', () => {
  it('production CSP: no eval, no framing, Stripe allowed, no toolbar', () => {
    const csp = contentSecurityPolicy({ nodeEnv: 'production', vercelEnv: 'production' });
    expect(directive(csp, 'script-src')).not.toContain('unsafe-eval');
    expect(directive(csp, 'script-src')).toContain('https://js.stripe.com');
    expect(directive(csp, 'frame-src')).toContain('https://hooks.stripe.com');
    expect(directive(csp, 'frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(directive(csp, 'object-src')).toBe("object-src 'none'");
    expect(directive(csp, 'form-action')).toBe("form-action 'self'");
    expect(csp).not.toContain('vercel.live');
    expect(csp).toContain('upgrade-insecure-requests');
  });

  it('allows the Vercel Toolbar only on previews and eval only in development', () => {
    expect(contentSecurityPolicy({ nodeEnv: 'production', vercelEnv: 'preview' })).toContain('https://vercel.live');
    expect(directive(contentSecurityPolicy({ nodeEnv: 'development' }), 'script-src')).toContain("'unsafe-eval'");
  });

  it('sends the hardening headers', () => {
    const h = Object.fromEntries(securityHeaders({ nodeEnv: 'production' }).map((x) => [x.key, x.value]));
    expect(h['X-Frame-Options']).toBe('DENY');
    expect(h['X-Content-Type-Options']).toBe('nosniff');
    expect(h['Strict-Transport-Security']).toMatch(/max-age=\d{8}/);
    expect(h['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
  });
});
