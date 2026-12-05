// The private Blob store behind a small interface (T1104), so tests use an in-memory fake and never the network.
// Only web holds BLOB_READ_WRITE_TOKEN. Every call is `access: 'private'`: a blob is never reachable by URL alone, and
// the Blob URLs the SDK returns are dropped here (callers only ever see pathnames).
import { createReadStream } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { del, get, put } from '@vercel/blob';

export interface BlobStore {
  /** Stores `body` at `pathname` (WebP). Never overwrites: pathnames are random. */
  put(pathname: string, body: Buffer): Promise<void>;
  /** The blob's bytes as a stream, or null when it does not exist. */
  get(pathname: string): Promise<ReadableStream<Uint8Array> | null>;
  /** Deletes the blobs (missing ones are ignored). */
  del(pathnames: readonly string[]): Promise<void>;
}

export function vercelBlobStore(token: string): BlobStore {
  return {
    async put(pathname, body) {
      await put(pathname, body, {
        access: 'private',
        token,
        contentType: 'image/webp',
        addRandomSuffix: false,
        allowOverwrite: false,
      });
    },
    async get(pathname) {
      const res = await get(pathname, { access: 'private', token });
      return res && res.statusCode === 200 ? res.stream : null;
    },
    async del(pathnames) {
      if (pathnames.length === 0) return;
      await del([...pathnames], { token });
    },
  };
}

/**
 * Demo only (T1704, scripts/demo/setup.mjs): a folder on the demo machine stands in for the private Blob store, so the
 * seeded images and uploads work without a Blob token. Same pathnames and rules: `put` never overwrites, and a
 * pathname that would leave the folder is refused. Used only when DEMO_BLOB_DIR is set in development (uploads/index.ts).
 */
export function localDemoBlobStore(dir: string): BlobStore {
  const root = resolve(dir);
  const fileOf = (pathname: string): string => {
    const file = resolve(root, pathname);
    if (!file.startsWith(root + sep)) throw new Error('pathname outside the demo blob folder');
    return file;
  };
  return {
    async put(pathname, body) {
      const file = fileOf(pathname);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, body, { flag: 'wx' });
    },
    async get(pathname) {
      const file = fileOf(pathname);
      try {
        await stat(file);
      } catch {
        return null;
      }
      return Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>;
    },
    async del(pathnames) {
      for (const pathname of pathnames) {
        await rm(fileOf(pathname), { force: true });
      }
    },
  };
}

/** In-memory store for tests and local experiments only. */
export function memoryBlobStore(): BlobStore & { files: Map<string, Buffer>; deleted: string[] } {
  const files = new Map<string, Buffer>();
  const deleted: string[] = [];
  return {
    files,
    deleted,
    async put(pathname, body) {
      if (files.has(pathname)) throw new Error('blob exists');
      files.set(pathname, Buffer.from(body));
    },
    async get(pathname) {
      const body = files.get(pathname);
      if (!body) return null;
      return new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(body));
          controller.close();
        },
      });
    },
    async del(pathnames) {
      for (const p of pathnames) {
        files.delete(p);
        deleted.push(p);
      }
    },
  };
}
