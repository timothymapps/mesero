import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The Tailwind indigo button colour is the pre-M12 look; buttons use `buttonVariants` (cobalt primary) instead.
// The pattern is assembled from parts so this file does not match its own search.
const LEGACY = new RegExp(`bg-${'indigo'}-`);
const SRC = fileURLToPath(new URL('..', import.meta.url));
const SCANNED = /\.(tsx?|css)$/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return SCANNED.test(name) ? [path] : [];
  });
}

describe('legacy styles', () => {
  it('no legacy indigo background utilities left in apps/web/src', () => {
    // Allow-list: none. Add a path here only with a written reason next to it.
    const allowList: string[] = [];
    const hits = sourceFiles(SRC)
      .filter((file) => !allowList.includes(relative(SRC, file)))
      .filter((file) => LEGACY.test(readFileSync(file, 'utf8')))
      .map((file) => relative(SRC, file));
    expect(hits).toEqual([]);
  });
});
