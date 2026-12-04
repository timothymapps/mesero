// E25 secrets scan (T900): no live keys or tokens in tracked files; session dumps and the Mobiscroll registry token
// are not tracked. Reports file:line only, never the matched value.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));
/** This file holds the patterns themselves; once tracked it would match them. */
const SELF = 'tests/acceptance/src/E25_secrets.test.ts';

function git(args: string[]): string {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) {
    if ((e as { status?: number }).status === 1) return ''; // git grep: no match
    throw e;
  }
}

/** Patterns for real credentials. Placeholders (`sk_test_replace_me`, `-----BEGIN PRIVATE KEY-----\nFAKE`) do not match. */
const PATTERNS: [string, string][] = [
  ['stripe live key', '(sk|rk|pk)_live_[0-9A-Za-z]{10,}'],
  ['stripe webhook secret', 'whsec_[0-9A-Za-z]{24,}'],
  ['stripe test secret key', 'sk_test_[0-9A-Za-z]{24,}'],
  ['private key', '-----BEGIN [A-Z ]*PRIVATE KEY-----(\\n)?[A-Za-z0-9+/]{20,}'],
  ['google client secret', 'GOCSPX-[0-9A-Za-z_-]{20,}'],
  ['aws key', 'AKIA[0-9A-Z]{16}'],
  ['npm/registry token', String.raw`_authToken=[^$\s{]+`],
  ['twilio auth token', 'TWILIO_AUTH_TOKEN=[0-9a-f]{32}'],
  ['vapid private key', 'VAPID_PRIVATE_KEY=[A-Za-z0-9_-]{40,}'],
];

describe('E25 secrets scan', () => {
  it.each(PATTERNS)('E25_no_%s_in_tracked_files', (_name, pattern) => {
    const hits = git(['grep', '-I', '-n', '-E', '-e', pattern, '--', '.', ':!pnpm-lock.yaml', `:!${SELF}`])
      .split('\n')
      .filter(Boolean)
      .map((l) => l.split(':').slice(0, 2).join(':')); // file:line, never the value
    expect(hits).toEqual([]);
  });

  it('E25_session_dumps_env_files_and_the_mobiscroll_token_are_not_tracked', () => {
    const tracked = git(['ls-files']).split('\n');
    expect(tracked.filter((f) => /(^|\/)session(Yahdiel)?\.json$/i.test(f))).toEqual([]);
    expect(tracked.filter((f) => /(^|\/)\.env(\.local|\.production|\.development)?$/.test(f))).toEqual([]);
    expect(git(['grep', '-I', '-l', '-i', String.raw`npm\.mobiscroll\.com`, '--', '.', ':!*.md'])).toBe('');
  });

  it('E25_the_scan_catches_a_planted_key (self-test)', () => {
    const fake = ['sk', 'live', 'a1B2c3D4e5F6g7H8i9J0'].join('_');
    expect(new RegExp(PATTERNS[0]![1]).test(fake)).toBe(true);
    expect(new RegExp(PATTERNS[0]![1]).test('sk_test_replace_me')).toBe(false);
  });
});
