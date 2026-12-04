// Upload flow and image route access (T1104) with a fake Blob store and an in-memory repo: no network, no database.
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryBlobStore } from './blob';
import { MAX_UPLOAD_BYTES } from './image';
import { memoryImageRepo } from './repo';
import { canViewImage, isOwnUploadOrExternal, retireImages, serveImage, uploadImage, type AccessDeps, type UploadDeps } from './service';
import { fileOf, jpegBytes, pngBytes } from './test-images';

const ORIGIN = 'https://app.mesero.test';
const WORKER = 'worker-1';
const OWNER = 'owner-1';
const STRANGER = 'owner-2';
const R = 'restaurant-1';
const R_OTHER = 'restaurant-2';

let repo: ReturnType<typeof memoryImageRepo>;
let blob: ReturnType<typeof memoryBlobStore>;
let deps: UploadDeps;
let ids: number;

beforeEach(() => {
  repo = memoryImageRepo();
  blob = memoryBlobStore();
  ids = 0;
  deps = {
    repo,
    blob,
    origin: ORIGIN,
    now: () => new Date('2027-03-01T12:00:00Z'),
    newId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  };
});

const save = vi.fn(async (_url: string) => ({ ok: true as const }));
const upload = async (file: unknown, kind: 'PHOTO' | 'LOGO' = 'PHOTO', subjectId = WORKER, userId = WORKER) =>
  uploadImage(deps, { kind, subjectId, userId, file, save });

describe('uploadImage', () => {
  beforeEach(() => save.mockClear());

  it('stores a re-encoded WebP under a random private pathname and saves the app route URL', async () => {
    const result = await upload(fileOf(await jpegBytes(900, 600), 'yo.jpg', 'image/jpeg'));

    const id = '00000000-0000-4000-8000-000000000001';
    expect(result).toEqual({ ok: true, url: `${ORIGIN}/api/images/photos/${id}` });
    expect(save).toHaveBeenCalledWith(`${ORIGIN}/api/images/photos/${id}`);
    expect([...blob.files.keys()]).toEqual([`photos/${id}.webp`]);
    const meta = await sharp(blob.files.get(`photos/${id}.webp`)!).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 512 });
    expect(repo.rows).toMatchObject([{ id, kind: 'PHOTO', subjectId: WORKER, uploadedBy: WORKER, deletedAt: null }]);
  });

  it('logos go under logos/', async () => {
    const result = await upload(fileOf(await pngBytes()), 'LOGO', R, OWNER);
    expect(result).toMatchObject({ ok: true, url: expect.stringContaining('/api/images/logos/') });
    expect([...blob.files.keys()][0]).toMatch(/^logos\/[0-9a-f-]{36}\.webp$/);
  });

  it('refuses by magic bytes, not by name or MIME type, and stores nothing', async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(await upload(fileOf(svg, 'logo.png', 'image/png'))).toEqual({ ok: false, code: 'BAD_TYPE' });
    expect(blob.files.size).toBe(0);
    expect(save).not.toHaveBeenCalled();
  });

  it('refuses files over 2 MB and missing files', async () => {
    const big = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    big.set(await pngBytes());
    expect(await upload(fileOf(big))).toEqual({ ok: false, code: 'TOO_LARGE' });
    expect(await upload(null)).toEqual({ ok: false, code: 'NO_FILE' });
    expect(blob.files.size).toBe(0);
  });

  it('a file that passes the magic-byte check but does not decode is refused (and counted)', async () => {
    const fake = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('nope')]);
    expect(await upload(fileOf(fake))).toEqual({ ok: false, code: 'BAD_TYPE' });
    expect(blob.files.size).toBe(0);
    expect(repo.rows[0]?.deletedAt).not.toBeNull();
  });

  it('is disabled without a Blob store', async () => {
    deps.blob = null;
    expect(await upload(fileOf(await pngBytes()))).toEqual({ ok: false, code: 'UPLOADS_DISABLED' });
    expect(repo.rows).toHaveLength(0);
  });

  it('rate-limits per user: the 11th upload within an hour is refused', async () => {
    const png = await pngBytes();
    for (let i = 0; i < 10; i++) expect((await upload(fileOf(png))).ok).toBe(true);
    expect(await upload(fileOf(png))).toEqual({ ok: false, code: 'RATE_LIMITED' });
    // Another user is not affected.
    expect((await upload(fileOf(png), 'PHOTO', 'worker-2', 'worker-2')).ok).toBe(true);
  });

  it('deletes the old blob on replace', async () => {
    const first = await upload(fileOf(await pngBytes()));
    const second = await upload(fileOf(await pngBytes()));
    expect(first.ok && second.ok).toBe(true);
    const id1 = '00000000-0000-4000-8000-000000000001';
    const id2 = '00000000-0000-4000-8000-000000000002';
    expect(blob.deleted).toEqual([`photos/${id1}.webp`]);
    expect([...blob.files.keys()]).toEqual([`photos/${id2}.webp`]);
    expect(repo.rows.find((r) => r.id === id1)?.deletedAt).not.toBeNull();
    expect(repo.rows.find((r) => r.id === id2)?.deletedAt).toBeNull();
  });

  it("does not touch another subject's uploads", async () => {
    await upload(fileOf(await pngBytes()), 'LOGO', R_OTHER, STRANGER);
    await upload(fileOf(await pngBytes()), 'LOGO', R, OWNER);
    await upload(fileOf(await pngBytes()), 'LOGO', R, OWNER);
    expect(blob.deleted).toEqual(['logos/00000000-0000-4000-8000-000000000002.webp']);
    expect(blob.files.has('logos/00000000-0000-4000-8000-000000000001.webp')).toBe(true);
  });

  it('removes the new blob again when saving the URL fails, and keeps the old one', async () => {
    await upload(fileOf(await pngBytes()));
    save.mockResolvedValueOnce({ ok: false, code: 'NO_PROFILE' } as never);
    expect(await upload(fileOf(await pngBytes()))).toEqual({ ok: false, code: 'NO_PROFILE' });
    expect([...blob.files.keys()]).toEqual(['photos/00000000-0000-4000-8000-000000000001.webp']);
  });

  it('a blob that cannot be deleted stays live, so the next replace retries', async () => {
    await upload(fileOf(await pngBytes()));
    const del = vi.spyOn(blob, 'del').mockRejectedValueOnce(new Error('network'));
    await upload(fileOf(await pngBytes()));
    expect(await repo.liveFor('PHOTO', WORKER)).toHaveLength(2);
    del.mockRestore();
    await retireImages(deps, 'PHOTO', WORKER, null);
    expect(await repo.liveFor('PHOTO', WORKER)).toHaveLength(0);
    expect(blob.files.size).toBe(0);
  });
});

describe('isOwnUploadOrExternal', () => {
  it("accepts non-upload URLs, and an upload only when it is the subject's own and of that kind", async () => {
    const mine = await upload(fileOf(await pngBytes()));
    const logo = await upload(fileOf(await pngBytes()), 'LOGO', R, OWNER);
    if (!mine.ok || !logo.ok) throw new Error('setup');
    expect(await isOwnUploadOrExternal(deps, 'https://lh3.googleusercontent.com/a/x', 'PHOTO', WORKER)).toBe(true);
    expect(await isOwnUploadOrExternal(deps, mine.url, 'PHOTO', WORKER)).toBe(true);
    expect(await isOwnUploadOrExternal(deps, mine.url, 'PHOTO', 'someone-else')).toBe(false);
    expect(await isOwnUploadOrExternal(deps, logo.url, 'PHOTO', WORKER)).toBe(false);
    expect(await isOwnUploadOrExternal(deps, `${ORIGIN}/api/images/photos/00000000-0000-4000-8000-00000000ffff`, 'PHOTO', WORKER)).toBe(
      false,
    );
    expect(await isOwnUploadOrExternal(deps, `https://elsewhere.test/api/images/photos/x`, 'PHOTO', WORKER)).toBe(false);
  });
});

describe('GET /api/images/[kind]/[id] (serveImage)', () => {
  // OWNER runs R, which has an offer with WORKER; STRANGER runs R_OTHER, which cannot see WORKER.
  const access: AccessDeps = {
    managedRestaurants: async (userId) =>
      userId === OWNER ? [{ restaurantId: R, role: 'OWNER' }] : userId === STRANGER ? [{ restaurantId: R_OTHER, role: 'MANAGER' }] : [],
    workerVisibleTo: async (m, workerUserId) => m.restaurantId === R && workerUserId === WORKER,
  };
  const get = (viewer: string | null, kind: string, id: string) =>
    serveImage({ repo, blob, access }, viewer ? { id: viewer } : null, kind, id);
  const idOf = (url: string) => url.split('/').pop()!;

  let photoId: string;
  let logoId: string;
  beforeEach(async () => {
    const photo = await upload(fileOf(await pngBytes()));
    const logo = await upload(fileOf(await pngBytes()), 'LOGO', R, OWNER);
    if (!photo.ok || !logo.ok) throw new Error('setup');
    photoId = idOf(photo.url);
    logoId = idOf(logo.url);
  });

  const expect404 = async (res: Response) => {
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-type')).not.toBe('image/webp');
  };
  const expectImage = async (res: Response) => {
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('cache-control')).toBe('private, max-age=300');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const body = Buffer.from(await res.arrayBuffer());
    expect((await sharp(body).metadata()).format).toBe('webp');
  };

  it('signed out → 404 for photos and logos', async () => {
    await expect404(await get(null, 'photos', photoId));
    await expect404(await get(null, 'logos', logoId));
  });

  it('worker photo: the worker themself → 200', async () => {
    await expectImage(await get(WORKER, 'photos', photoId));
  });

  it('worker photo: owner of a related restaurant → 200; unrelated owner → 404; plain worker → 404', async () => {
    await expectImage(await get(OWNER, 'photos', photoId));
    await expect404(await get(STRANGER, 'photos', photoId));
    await expect404(await get('worker-2', 'photos', photoId));
  });

  it('marketplace errors deny (404), they never grant', async () => {
    const failing: AccessDeps = { ...access, workerVisibleTo: async () => Promise.reject(new Error('down')) };
    await expect404(await serveImage({ repo, blob, access: failing }, { id: OWNER }, 'photos', photoId));
  });

  it('logo: any signed-in user → 200', async () => {
    await expectImage(await get('worker-2', 'logos', logoId));
    await expectImage(await get(STRANGER, 'logos', logoId));
  });

  it('wrong kind, unknown or malformed id, replaced image, uploads disabled → 404', async () => {
    await expect404(await get(WORKER, 'logos', photoId));
    await expect404(await get(WORKER, 'files', photoId));
    await expect404(await get(WORKER, 'photos', '00000000-0000-4000-8000-00000000ffff'));
    await expect404(await get(WORKER, 'photos', '../logos/x'));
    await retireImages(deps, 'PHOTO', WORKER, null);
    await expect404(await get(WORKER, 'photos', photoId));
    await expect404(await serveImage({ repo, blob: null, access }, { id: OWNER }, 'logos', logoId));
  });
});

describe('canViewImage', () => {
  it('checks at most 10 restaurants and stops at the first that can see the worker', async () => {
    const asked: string[] = [];
    const many: AccessDeps = {
      managedRestaurants: async () => Array.from({ length: 15 }, (_, i) => ({ restaurantId: `r${i}`, role: 'OWNER' as const })),
      workerVisibleTo: async (m) => {
        asked.push(m.restaurantId);
        return m.restaurantId === 'r3';
      },
    };
    expect(await canViewImage(many, OWNER, { id: 'x', kind: 'PHOTO', subjectId: WORKER })).toBe(true);
    expect(asked).toEqual(['r0', 'r1', 'r2', 'r3']);
    asked.length = 0;
    const none: AccessDeps = { ...many, workerVisibleTo: async (m) => (asked.push(m.restaurantId), false) };
    expect(await canViewImage(none, OWNER, { id: 'x', kind: 'PHOTO', subjectId: WORKER })).toBe(false);
    expect(asked).toHaveLength(10);
  });
});
