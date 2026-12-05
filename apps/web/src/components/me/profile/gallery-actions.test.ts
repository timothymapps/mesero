// "Más fotos" Server Actions (T1701). Stubs only: a fake marketplace that stores the profile, the real upload flow on a
// fake Blob store and in-memory records. The subject is always the session user; the limit is enforced on the server.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerProfileDto } from '@mesero/contracts';

const state = vi.hoisted(() => ({
  profile: null as Record<string, unknown> | null,
  putMyProfile: vi.fn(),
  requireUser: vi.fn(),
  uploads: undefined as unknown,
}));

vi.mock('server-only', () => ({}));
vi.mock('lib/session', () => ({ requireUser: state.requireUser }));
vi.mock('lib/db', () => ({ db: () => ({}) }));
vi.mock('server/clients', () => {
  class ServiceError extends Error {
    constructor(
      readonly code: string,
      readonly status: number,
    ) {
      super(code);
    }
  }
  class ServiceUnavailableError extends Error {}
  return {
    ServiceError,
    ServiceUnavailableError,
    workerContext: (userId: string) => ({ userId, scopes: [] }),
    marketplace: () => ({
      myProfile: async () => {
        if (!state.profile) throw new ServiceError('NOT_FOUND', 404);
        return state.profile;
      },
      putMyProfile: state.putMyProfile,
    }),
  };
});
vi.mock('server/uploads', () => ({ uploadDeps: () => state.uploads }));

const { removeGalleryPhoto, reorderGalleryPhotos, uploadGalleryPhoto } = await import('./gallery-actions');
const { saveMyProfile } = await import('./actions');
const { memoryBlobStore } = await import('server/uploads/blob');
const { memoryImageRepo } = await import('server/uploads/repo');
const { fileOf, pngBytes } = await import('server/uploads/test-images');

const USER_ID = '00000000-0000-4000-8000-0000000000a1';
const OTHER_ID = '00000000-0000-4000-8000-0000000000b2';
const ORIGIN = 'https://app.mesero.test';
const STORED: WorkerProfileDto = {
  userId: USER_ID,
  firstName: 'Ana',
  lastInitial: 'R',
  bio: 'Camarera',
  photoUrl: null,
  galleryUrls: [],
  positions: ['SERVER'],
  cuisineTypes: [],
  townCodes: ['SAN_JUAN'],
  preferredDays: [1, 2],
  preferredBands: ['DINNER'],
  maxHoursPerWeek: 30,
  minHourlyCents: 1250,
  minShiftMinutes: 240,
  maxShiftMinutes: 480,
  discoverable: true,
  phoneVerified: true,
  ratingAvg: 4.5,
  ratingCount: 2,
};

let repo: ReturnType<typeof memoryImageRepo>;
let blob: ReturnType<typeof memoryBlobStore>;

beforeEach(() => {
  repo = memoryImageRepo();
  blob = memoryBlobStore();
  state.uploads = { repo, blob, origin: ORIGIN, now: () => new Date() };
  state.profile = { ...STORED };
  state.putMyProfile.mockReset().mockImplementation(async (_ctx: unknown, body: Record<string, unknown>) => {
    state.profile = { ...state.profile, ...body };
    return state.profile;
  });
  state.requireUser.mockReset().mockResolvedValue({ id: USER_ID, name: 'Ana Rivera', phoneVerified: true, isPlatformAdmin: false });
});

const photoForm = async () => {
  const form = new FormData();
  form.set('photo', fileOf(await pngBytes()));
  return form;
};
const gallery = () => (state.profile?.galleryUrls ?? []) as string[];
const liveIds = async () => (await repo.liveFor('GALLERY', USER_ID)).map((r) => r.id).sort();
const idOf = (url: string) => url.split('/').pop()!;

describe('uploadGalleryPhoto', () => {
  it('adds up to 2 photos for the session user, keeping the main photo and every other field', async () => {
    state.profile = { ...STORED, photoUrl: 'https://lh3.googleusercontent.com/a/main' };
    const first = await uploadGalleryPhoto(await photoForm());
    const second = await uploadGalleryPhoto(await photoForm());
    expect(first.ok && second.ok).toBe(true);
    expect(gallery()).toHaveLength(2);
    expect(gallery().every((u) => u.startsWith(`${ORIGIN}/api/images/gallery/`))).toBe(true);
    expect(state.profile).toMatchObject({ photoUrl: 'https://lh3.googleusercontent.com/a/main', bio: 'Camarera', discoverable: true });
    const body = state.putMyProfile.mock.calls[1]?.[1] as Record<string, unknown>;
    expect(body).not.toHaveProperty('userId');
    expect(body).not.toHaveProperty('phoneVerified');
    expect(await liveIds()).toEqual(gallery().map(idOf).sort());
    expect(blob.files.size).toBe(2);
    expect(repo.rows.every((r) => r.subjectId === USER_ID && r.uploadedBy === USER_ID)).toBe(true);
  });

  it('a 3rd photo is refused with LIMIT_REACHED; its blob is removed and the 2 stay', async () => {
    await uploadGalleryPhoto(await photoForm());
    await uploadGalleryPhoto(await photoForm());
    const before = [...gallery()];
    await expect(uploadGalleryPhoto(await photoForm())).resolves.toEqual({ ok: false, code: 'LIMIT_REACHED' });
    expect(gallery()).toEqual(before);
    expect(blob.files.size).toBe(2);
    expect(await liveIds()).toEqual(before.map(idOf).sort());
  });

  it('needs a saved profile (NO_PROFILE) and a file (NO_FILE)', async () => {
    state.profile = null;
    await expect(uploadGalleryPhoto(await photoForm())).resolves.toEqual({ ok: false, code: 'NO_PROFILE' });
    expect(blob.files.size).toBe(0);
    state.profile = { ...STORED };
    await expect(uploadGalleryPhoto(new FormData())).resolves.toEqual({ ok: false, code: 'NO_FILE' });
  });
});

describe('removeGalleryPhoto / reorderGalleryPhotos', () => {
  it('removing one retires its upload and keeps the other', async () => {
    await uploadGalleryPhoto(await photoForm());
    await uploadGalleryPhoto(await photoForm());
    const [a, b] = gallery();
    await expect(removeGalleryPhoto(a)).resolves.toMatchObject({ ok: true, data: { galleryUrls: [b] } });
    expect(blob.deleted).toEqual([`gallery/${idOf(a!)}.webp`]);
    expect(await liveIds()).toEqual([idOf(b!)]);
    await expect(removeGalleryPhoto(a)).resolves.toEqual({ ok: false, code: 'PHOTO_NOT_FOUND' });
    await expect(removeGalleryPhoto(42)).resolves.toEqual({ ok: false, code: 'INVALID_INPUT' });
  });

  it('reorders only the stored photos, and deletes nothing', async () => {
    await uploadGalleryPhoto(await photoForm());
    await uploadGalleryPhoto(await photoForm());
    const [a, b] = gallery();
    await expect(reorderGalleryPhotos([b, a])).resolves.toMatchObject({ ok: true, data: { galleryUrls: [b, a] } });
    expect(blob.deleted).toEqual([]);
    await expect(reorderGalleryPhotos([a, 'https://lh3.googleusercontent.com/x'])).resolves.toEqual({ ok: false, code: 'INVALID_INPUT' });
    await expect(reorderGalleryPhotos([a, b, a])).resolves.toEqual({ ok: false, code: 'INVALID_INPUT' });
    expect(gallery()).toEqual([b, a]);
  });
});

describe('saveMyProfile with galleryUrls', () => {
  it("refuses another user's gallery upload; accepts the caller's own", async () => {
    await uploadGalleryPhoto(await photoForm());
    const mine = gallery()[0]!;
    state.requireUser.mockResolvedValue({ id: OTHER_ID, name: 'Beto', phoneVerified: true, isPlatformAdmin: false });
    const body = { ...STORED, galleryUrls: [mine] };
    await expect(saveMyProfile(body)).resolves.toEqual({ ok: false, code: 'INVALID_INPUT' });
    state.requireUser.mockResolvedValue({ id: USER_ID, name: 'Ana', phoneVerified: true, isPlatformAdmin: false });
    await expect(saveMyProfile(body)).resolves.toMatchObject({ ok: true });
    await expect(saveMyProfile({ ...STORED, galleryUrls: [mine, mine] })).resolves.toEqual({ ok: false, code: 'INVALID_INPUT' });
  });
});
