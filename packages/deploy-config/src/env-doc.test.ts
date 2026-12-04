import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderEnvDoc } from './env-doc';

const doc = fileURLToPath(new URL('../../../docs/env.md', import.meta.url));

describe('docs/env.md', () => {
  it('matches packages/env (regenerate with UPDATE_ENV_DOC=1)', () => {
    const want = renderEnvDoc();
    if (process.env.UPDATE_ENV_DOC === '1') writeFileSync(doc, want);
    expect(readFileSync(doc, 'utf8').replace(/\r\n/g, '\n')).toBe(want);
  });

  it('marks credentials as sensitive', () => {
    const line = (name: string) => renderEnvDoc().split('\n').find((l) => l.startsWith(`| \`${name}\``)) ?? '';
    for (const n of ['DATABASE_URL', 'STRIPE_SECRET_KEY', 'CRON_SECRET', 'SERVICE_JWT_PRIVATE_KEY', 'FEED_TOKEN_PEPPER']) {
      expect(line(n)).toMatch(/\| yes \|/);
    }
    expect(line('APP_URL')).not.toMatch(/\| yes \| yes/);
  });
});
