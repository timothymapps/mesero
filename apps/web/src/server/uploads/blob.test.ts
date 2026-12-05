// The demo's local stand-in for the private Blob store (T1704): same pathnames and rules as the Blob store, on a folder.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localDemoBlobStore } from './blob';

async function bytesOf(stream: ReadableStream<Uint8Array> | null): Promise<string | null> {
  if (!stream) return null;
  return new Response(stream).text();
}

describe('localDemoBlobStore', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'mesero-blobs-'));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('stores under the pathname, reads it back, and never overwrites', async () => {
    const store = localDemoBlobStore(dir);
    await store.put('photos/a.webp', Buffer.from('one'));
    expect(await bytesOf(await store.get('photos/a.webp'))).toBe('one');
    await expect(store.put('photos/a.webp', Buffer.from('two'))).rejects.toThrow();
    expect(await bytesOf(await store.get('photos/a.webp'))).toBe('one');
  });

  it('answers null for a missing blob and ignores a missing blob on delete', async () => {
    const store = localDemoBlobStore(dir);
    expect(await store.get('gallery/missing.webp')).toBeNull();
    await expect(store.del(['gallery/missing.webp'])).resolves.toBeUndefined();
    await store.put('gallery/b.webp', Buffer.from('two'));
    await store.del(['gallery/b.webp']);
    expect(await store.get('gallery/b.webp')).toBeNull();
  });

  it('refuses a pathname that would leave the folder', async () => {
    const store = localDemoBlobStore(dir);
    await expect(store.put('../escape.webp', Buffer.from('x'))).rejects.toThrow(/outside/);
    await expect(store.get('../../etc/passwd')).rejects.toThrow(/outside/);
  });
});
