// T1701: the worker gallery and the restaurant's photos of the place and menu, through the same upload pipeline and
// image route as T1104. Fake Blob store and in-memory repo: no network, no database.
import sharp from 'sharp';
import { beforeEach, describe, expect, it } from 'vitest';
import { memoryBlobStore } from './blob';
import { memoryImageRepo } from './repo';
import { canViewImage, OUTPUT_SIZE_OF_KIND, retireImages, serveImage, uploadImage, type AccessDeps, type SaveResult, type UploadDeps } from './service';
import { fileOf, jpegBytes, pngBytes } from './test-images';
import type { ImageKindValue } from './urls';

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

const idN = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const idOf = (url: string) => url.split('/').pop()!;

/**
 * A subject's list of `kind`, saved the way the actions do: add up to `max`, refuse past it, report the list in use.
 */
function listStore(max: number) {
  let urls: string[] = [];
  return {
    get urls() {
      return urls;
    },
    set urls(next: string[]) {
      urls = next;
    },
    save: async (url: string): Promise<SaveResult> => {
      if (urls.length >= max) return { ok: false, code: 'LIMIT_REACHED' };
      urls = [...urls, url];
      return { ok: true, inUse: urls };
    },
  };
}

const uploadAs = async (kind: ImageKindValue, subjectId: string, userId: string, save: (url: string) => Promise<SaveResult>) =>
  uploadImage(deps, { kind, subjectId, userId, file: fileOf(await pngBytes()), save });

describe('upload per kind (T1701)', () => {
  it.each([
    ['GALLERY', 'gallery', WORKER],
    ['PLACE', 'places', R],
    ['MENU', 'menus', R],
  ] as const)('%s uploads go under %s/ and are served from /api/images/%s/', async (kind, route, subject) => {
    const result = await uploadAs(kind, subject, kind === 'GALLERY' ? WORKER : OWNER, async () => ({ ok: true }));
    expect(result).toEqual({ ok: true, url: `${ORIGIN}/api/images/${route}/${idN(1)}` });
    expect([...blob.files.keys()]).toEqual([`${route}/${idN(1)}.webp`]);
    expect(repo.rows).toMatchObject([{ id: idN(1), kind, subjectId: subject }]);
  });

  it('re-encodes to WebP without metadata, larger for gallery/place and largest for the menu', async () => {
    const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: { r: 10, g: 20, b: 30 } } })
      .withMetadata({ exif: { IFD0: { Copyright: 'secret-gps-owner' } } })
      .jpeg()
      .toBuffer();
    for (const kind of ['PHOTO', 'GALLERY', 'PLACE', 'MENU'] as const) {
      const r = await uploadImage(deps, { kind, subjectId: kind === 'PLACE' || kind === 'MENU' ? R : WORKER, userId: WORKER, file: fileOf(big, 'a.jpg', 'image/jpeg'), save: async () => ({ ok: true }) });
      if (!r.ok) throw new Error(`upload ${kind} failed`);
      const stored = blob.files.get(`${r.url.split('/api/images/')[1]}.webp`)!;
      const meta = await sharp(stored).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.width).toBe(OUTPUT_SIZE_OF_KIND[kind]);
      expect(meta.exif).toBeUndefined();
      expect(stored.toString('latin1')).not.toContain('secret-gps-owner');
    }
    expect(OUTPUT_SIZE_OF_KIND).toMatchObject({ PHOTO: 512, LOGO: 512, GALLERY: 1024, PLACE: 1024, MENU: 1600 });
  });

  it('same type and size checks: SVG by magic bytes and files over 2 MB are refused for every new kind', async () => {
    const svg = fileOf(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'menu.png', 'image/png');
    const big = new Uint8Array(2 * 1024 * 1024 + 1);
    big.set(await jpegBytes());
    for (const kind of ['GALLERY', 'PLACE', 'MENU'] as const) {
      expect(await uploadImage(deps, { kind, subjectId: R, userId: OWNER, file: svg, save: async () => ({ ok: true }) })).toEqual({ ok: false, code: 'BAD_TYPE' });
      expect(await uploadImage(deps, { kind, subjectId: R, userId: OWNER, file: fileOf(big), save: async () => ({ ok: true }) })).toEqual({ ok: false, code: 'TOO_LARGE' });
    }
    expect(blob.files.size).toBe(0);
  });

  it('gallery: a 3rd photo is refused by save, its blob removed and its record retired; the 2 in use stay', async () => {
    const gallery = listStore(2);
    expect((await uploadAs('GALLERY', WORKER, WORKER, gallery.save)).ok).toBe(true);
    expect((await uploadAs('GALLERY', WORKER, WORKER, gallery.save)).ok).toBe(true);
    expect(await uploadAs('GALLERY', WORKER, WORKER, gallery.save)).toEqual({ ok: false, code: 'LIMIT_REACHED' });
    expect([...blob.files.keys()].sort()).toEqual([`gallery/${idN(1)}.webp`, `gallery/${idN(2)}.webp`]);
    expect((await repo.liveFor('GALLERY', WORKER)).map((r) => r.id).sort()).toEqual([idN(1), idN(2)]);
    expect(blob.deleted).toEqual([`gallery/${idN(3)}.webp`]);
  });

  it('place photos: a 3rd is refused; menu: a 2nd is refused', async () => {
    const places = listStore(2);
    const menu = listStore(1);
    await uploadAs('PLACE', R, OWNER, places.save);
    await uploadAs('PLACE', R, OWNER, places.save);
    expect(await uploadAs('PLACE', R, OWNER, places.save)).toEqual({ ok: false, code: 'LIMIT_REACHED' });
    await uploadAs('MENU', R, OWNER, menu.save);
    expect(await uploadAs('MENU', R, OWNER, menu.save)).toEqual({ ok: false, code: 'LIMIT_REACHED' });
    expect((await repo.liveFor('PLACE', R))).toHaveLength(2);
    expect((await repo.liveFor('MENU', R))).toHaveLength(1);
  });

  it('a gallery photo does not retire the main photo, and the main photo does not retire the gallery', async () => {
    const gallery = listStore(2);
    await uploadImage(deps, { kind: 'PHOTO', subjectId: WORKER, userId: WORKER, file: fileOf(await pngBytes()), save: async () => ({ ok: true }) });
    await uploadAs('GALLERY', WORKER, WORKER, gallery.save);
    await uploadImage(deps, { kind: 'PHOTO', subjectId: WORKER, userId: WORKER, file: fileOf(await pngBytes()), save: async () => ({ ok: true }) });
    expect(blob.deleted).toEqual([`photos/${idN(1)}.webp`]);
    expect(await repo.liveFor('GALLERY', WORKER)).toHaveLength(1);
  });
});

describe('retireImages keeps the in-use set (T1701)', () => {
  it('adding a 2nd gallery photo keeps the 1st (the in-use list), not just the new id', async () => {
    const gallery = listStore(2);
    const first = await uploadAs('GALLERY', WORKER, WORKER, gallery.save);
    const second = await uploadAs('GALLERY', WORKER, WORKER, gallery.save);
    if (!first.ok || !second.ok) throw new Error('setup');
    expect(blob.deleted).toEqual([]);
    expect((await repo.liveFor('GALLERY', WORKER)).map((r) => r.id).sort()).toEqual([idOf(first.url), idOf(second.url)]);
  });

  it('replacing one of two keeps the other and retires the replaced one', async () => {
    const places = listStore(2);
    const a = await uploadAs('PLACE', R, OWNER, places.save);
    const b = await uploadAs('PLACE', R, OWNER, places.save);
    if (!a.ok || !b.ok) throw new Error('setup');
    // Replace `a`: the save swaps it for the new URL and reports the list in use.
    const replaced = await uploadAs('PLACE', R, OWNER, async (url) => {
      places.urls = places.urls.map((u) => (u === a.url ? url : u));
      return { ok: true, inUse: places.urls };
    });
    if (!replaced.ok) throw new Error('replace failed');
    expect(blob.deleted).toEqual([`places/${idOf(a.url)}.webp`]);
    expect((await repo.liveFor('PLACE', R)).map((r) => r.id).sort()).toEqual([idOf(b.url), idOf(replaced.url)].sort());
  });

  it('retireImages with a set keeps every listed id; with null retires all; external URLs in the list are ignored', async () => {
    const places = listStore(2);
    const a = await uploadAs('PLACE', R, OWNER, places.save);
    const b = await uploadAs('PLACE', R, OWNER, places.save);
    if (!a.ok || !b.ok) throw new Error('setup');
    await retireImages(deps, 'PLACE', R, [idOf(a.url), idOf(b.url)]);
    expect(blob.deleted).toEqual([]);
    await retireImages(deps, 'PLACE', R, [idOf(b.url)]);
    expect(blob.deleted).toEqual([`places/${idOf(a.url)}.webp`]);
    await retireImages(deps, 'PLACE', R, []);
    expect(await repo.liveFor('PLACE', R)).toEqual([]);
  });

  it("does not touch another subject's uploads of the same kind", async () => {
    await uploadAs('PLACE', R_OTHER, STRANGER, async () => ({ ok: true }));
    await uploadAs('PLACE', R, OWNER, async () => ({ ok: true }));
    await retireImages(deps, 'PLACE', R, null);
    expect(await repo.liveFor('PLACE', R_OTHER)).toHaveLength(1);
  });
});

describe('access to the new kinds (T1701)', () => {
  // OWNER runs R, which can see WORKER; STRANGER runs R_OTHER, which cannot.
  const access: AccessDeps = {
    managedRestaurants: async (userId) =>
      userId === OWNER ? [{ restaurantId: R, role: 'OWNER' }] : userId === STRANGER ? [{ restaurantId: R_OTHER, role: 'MANAGER' }] : [],
    workerVisibleTo: async (m, workerUserId) => m.restaurantId === R && workerUserId === WORKER,
  };
  const get = (viewer: string | null, kind: string, id: string) => serveImage({ repo, blob, access }, viewer ? { id: viewer } : null, kind, id);

  let galleryId: string;
  let placeId: string;
  let menuId: string;
  beforeEach(async () => {
    const g = await uploadAs('GALLERY', WORKER, WORKER, async () => ({ ok: true }));
    const p = await uploadAs('PLACE', R, OWNER, async () => ({ ok: true }));
    const m = await uploadAs('MENU', R, OWNER, async () => ({ ok: true }));
    if (!g.ok || !p.ok || !m.ok) throw new Error('setup');
    [galleryId, placeId, menuId] = [idOf(g.url), idOf(p.url), idOf(m.url)];
  });

  it('GALLERY follows the PHOTO rule: the worker and a related restaurant → 200; an unrelated restaurant and a plain worker → 404', async () => {
    expect((await get(WORKER, 'gallery', galleryId)).status).toBe(200);
    expect((await get(OWNER, 'gallery', galleryId)).status).toBe(200);
    expect((await get(STRANGER, 'gallery', galleryId)).status).toBe(404);
    expect((await get('worker-2', 'gallery', galleryId)).status).toBe(404);
    expect(await canViewImage(access, STRANGER, { id: galleryId, kind: 'GALLERY', subjectId: WORKER })).toBe(false);
  });

  it('PLACE and MENU follow the LOGO rule: any signed-in user (a worker with no restaurant) → 200', async () => {
    const ok = await get('worker-2', 'places', placeId);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/webp');
    expect(ok.headers.get('cache-control')).toBe('private, max-age=300');
    expect((await get('worker-2', 'menus', menuId)).status).toBe(200);
    expect((await get(STRANGER, 'menus', menuId)).status).toBe(200);
  });

  it('signed out, wrong kind, unknown id, retired image → the same 404', async () => {
    for (const [kind, id] of [
      ['gallery', galleryId],
      ['places', placeId],
      ['menus', menuId],
    ] as const) {
      const res = await get(null, kind, id);
      expect(res.status).toBe(404);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
    expect((await get(OWNER, 'places', galleryId)).status).toBe(404);
    expect((await get(OWNER, 'menus', placeId)).status).toBe(404);
    expect((await get(OWNER, 'gallery', idN(999))).status).toBe(404);
    await retireImages(deps, 'MENU', R, null);
    expect((await get(OWNER, 'menus', menuId)).status).toBe(404);
  });
});
