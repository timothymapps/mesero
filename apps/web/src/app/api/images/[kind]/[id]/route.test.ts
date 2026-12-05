// The image route's wiring (T1104): the session decides the viewer, and the server/uploads deps are used. The access
// matrix itself is covered in server/uploads/service.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryBlobStore } from '../../../../../server/uploads/blob';
import { memoryImageRepo } from '../../../../../server/uploads/repo';
import { uploadImage } from '../../../../../server/uploads/service';
import { fileOf, pngBytes } from '../../../../../server/uploads/test-images';

const state = vi.hoisted(() => ({
  session: null as null | { id: string },
  repo: undefined as unknown,
  blob: undefined as unknown,
  visible: false,
}));

vi.mock('lib/session', () => ({ getSession: async () => state.session }));
vi.mock('../../../../../server/uploads', () => ({
  uploadDeps: () => ({ repo: state.repo }),
  blobStore: () => state.blob,
  accessDeps: () => ({
    managedRestaurants: async (userId: string) => (userId === 'owner' ? [{ restaurantId: 'r1', role: 'OWNER' }] : []),
    workerVisibleTo: async () => state.visible,
  }),
}));

const { GET } = await import('./route');

let photoId = '';
let logoId = '';

beforeEach(async () => {
  const repo = memoryImageRepo();
  const blob = memoryBlobStore();
  state.repo = repo;
  state.blob = blob;
  state.session = null;
  state.visible = false;
  const deps = { repo, blob, origin: 'http://localhost:3000', now: () => new Date() };
  const save = async () => ({ ok: true as const });
  const photo = await uploadImage(deps, { kind: 'PHOTO', subjectId: 'worker', userId: 'worker', file: fileOf(await pngBytes()), save });
  const logo = await uploadImage(deps, { kind: 'LOGO', subjectId: 'r1', userId: 'owner', file: fileOf(await pngBytes()), save });
  if (!photo.ok || !logo.ok) throw new Error('setup');
  photoId = photo.url.split('/').pop()!;
  logoId = logo.url.split('/').pop()!;
});

const call = (kind: string, id: string) =>
  GET(new Request(`http://localhost:3000/api/images/${kind}/${id}`), { params: Promise.resolve({ kind, id }) });

describe('GET /api/images/[kind]/[id]', () => {
  it('signed out → 404', async () => {
    expect((await call('photos', photoId)).status).toBe(404);
    expect((await call('logos', logoId)).status).toBe(404);
  });

  it('worker self → 200 image/webp, private cache, nosniff', async () => {
    state.session = { id: 'worker' };
    const res = await call('photos', photoId);
    expect(res.status).toBe(200);
    expect(Object.fromEntries(res.headers)).toMatchObject({
      'content-type': 'image/webp',
      'cache-control': 'private, max-age=300',
      'x-content-type-options': 'nosniff',
    });
  });

  it('related owner → 200, unrelated owner → 404', async () => {
    state.session = { id: 'owner' };
    expect((await call('photos', photoId)).status).toBe(404);
    state.visible = true;
    expect((await call('photos', photoId)).status).toBe(200);
  });

  it('logo: any signed-in user → 200', async () => {
    state.session = { id: 'someone' };
    expect((await call('logos', logoId)).status).toBe(200);
  });

  it('T1701: gallery like photos, places and menus like logos; signed out → 404 for all', async () => {
    const deps = { repo: state.repo as ReturnType<typeof memoryImageRepo>, blob: state.blob as ReturnType<typeof memoryBlobStore>, origin: 'http://localhost:3000', now: () => new Date() };
    const save = async () => ({ ok: true as const });
    const up = async (kind: 'GALLERY' | 'PLACE' | 'MENU', subjectId: string, userId: string) => {
      const r = await uploadImage(deps, { kind, subjectId, userId, file: fileOf(await pngBytes()), save });
      if (!r.ok) throw new Error('setup');
      return r.url.split('/').pop()!;
    };
    const g = await up('GALLERY', 'worker', 'worker');
    const p = await up('PLACE', 'r1', 'owner');
    const m = await up('MENU', 'r1', 'owner');
    expect((await call('gallery', g)).status).toBe(404);
    expect((await call('places', p)).status).toBe(404);
    expect((await call('menus', m)).status).toBe(404);
    state.session = { id: 'someone' };
    expect((await call('gallery', g)).status).toBe(404);
    expect((await call('places', p)).status).toBe(200);
    expect((await call('menus', m)).status).toBe(200);
    state.session = { id: 'worker' };
    expect((await call('gallery', g)).status).toBe(200);
  });
});
