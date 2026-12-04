// T608: the visitor IP header from web is trusted only with a valid `web` token carrying gigs:proxy.
import { signServiceToken } from '@mesero/service-auth';
import { describe, expect, it } from 'vitest';
import { makeKeys } from '../../../../test/http-fixtures';
import { CLIENT_IP_HEADER, visitorIp } from './public';

describe('visitorIp', async () => {
  const web = await makeKeys();
  const other = await makeKeys();
  const keys = { web: web.pub, workforce: other.pub };
  const tok = (priv: string, iss: string, scope: string[]) =>
    signServiceToken({ privateKeyPem: priv, iss, aud: 'marketplace', sub: 'public', scope });
  const req = (h: Record<string, string>) => new Request('http://marketplace.test/api/v1/gigs', { headers: { 'x-real-ip': '10.1.1.1', ...h } });

  it('uses the header with a valid web gigs:proxy token', async () => {
    const r = req({ authorization: `Bearer ${await tok(web.priv, 'web', ['gigs:proxy'])}`, [CLIENT_IP_HEADER]: '203.0.113.7' });
    expect(await visitorIp(r, keys)).toBe('203.0.113.7');
  });

  it('ignores the header without a token, with a wrong scope, wrong issuer or a forged signature', async () => {
    expect(await visitorIp(req({ [CLIENT_IP_HEADER]: '203.0.113.7' }), keys)).toBe('10.1.1.1');
    for (const t of [
      await tok(web.priv, 'web', ['search:read']),
      await tok(other.priv, 'workforce', ['gigs:proxy']),
      await tok(other.priv, 'web', ['gigs:proxy']),
    ]) {
      expect(await visitorIp(req({ authorization: `Bearer ${t}`, [CLIENT_IP_HEADER]: '203.0.113.7' }), keys)).toBe('10.1.1.1');
    }
  });
});
