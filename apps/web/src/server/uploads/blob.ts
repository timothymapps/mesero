// The private Blob store behind a small interface (T1104), so tests use an in-memory fake and never the network.
// Only web holds BLOB_READ_WRITE_TOKEN. Every call is `access: 'private'`: a blob is never reachable by URL alone, and
// the Blob URLs the SDK returns are dropped here (callers only ever see pathnames).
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
