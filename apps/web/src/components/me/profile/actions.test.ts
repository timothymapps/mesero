import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerProfileDto } from '@mesero/contracts';

// Stubs only: no database, no marketplace. `state.googleImage` is what User.image holds for the session user.
const state = vi.hoisted(() => ({
  googleImage: null as string | null,
  findUnique: vi.fn(),
  myProfile: vi.fn(),
  putMyProfile: vi.fn(),
  requireUser: vi.fn(),
  uploads: undefined as unknown,
}));

vi.mock('server-only', () => ({}));
vi.mock('lib/session', () => ({ requireUser: state.requireUser }));
vi.mock('lib/db', () => ({ db: () => ({ user: { findUnique: state.findUnique } }) }));
vi.mock('lib/images', async () => {
  const { imageUrlPolicy } = await import('@mesero/contracts');
  return { imagePolicy: () => imageUrlPolicy(['lh3.googleusercontent.com'], 'test') };
});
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
    marketplace: () => ({ myProfile: state.myProfile, putMyProfile: state.putMyProfile }),
  };
});

vi.mock('server/uploads', () => ({ uploadDeps: () => state.uploads }));

const { removeProfilePhoto, applyGooglePhoto, saveMyProfile, uploadProfilePhoto } = await import('./actions');
const { memoryBlobStore } = await import('server/uploads/blob');
const { memoryImageRepo } = await import('server/uploads/repo');
const { fileOf, pngBytes } = await import('server/uploads/test-images');
const { ServiceError } = await import('server/clients');

const GOOGLE = 'https://lh3.googleusercontent.com/a/ACg8ocK-photo=s96-c';
const USER_ID = '00000000-0000-4000-8000-0000000000a1';

/** What GET /profile/me returns: the contract shape, including fields PUT does not accept. */
const STORED: WorkerProfileDto = {
  userId: USER_ID,
  firstName: 'Ana',
  lastInitial: 'R',
  bio: 'Camarera',
  photoUrl: null,
  positions: ['SERVER'],
  cuisineTypes: ['CRIOLLA'],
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

const ORIGIN = 'https://app.mesero.test';
let repo: ReturnType<typeof memoryImageRepo>;
let blob: ReturnType<typeof memoryBlobStore>;

beforeEach(() => {
  repo = memoryImageRepo();
  blob = memoryBlobStore();
  state.uploads = { repo, blob, origin: ORIGIN, now: () => new Date() };
  state.googleImage = GOOGLE;
  state.findUnique.mockReset().mockImplementation(async () => ({ image: state.googleImage }));
  state.myProfile.mockReset().mockResolvedValue(STORED);
  state.putMyProfile.mockReset().mockImplementation(async (_ctx: unknown, body: Record<string, unknown>) => ({
    ...STORED,
    photoUrl: body.photoUrl,
  }));
  state.requireUser.mockReset().mockResolvedValue({ id: USER_ID, name: 'Ana Rivera', phoneVerified: true, isPlatformAdmin: false });
});

describe('applyGooglePhoto', () => {
  it('saves the Google photo from the session user row, keeping every other profile field', async () => {
    const result = await applyGooglePhoto();

    expect(result.ok).toBe(true);
    expect(state.findUnique).toHaveBeenCalledWith({ where: { id: USER_ID }, select: { image: true } });
    expect(state.putMyProfile).toHaveBeenCalledTimes(1);
    const body = state.putMyProfile.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(body).toEqual({
      firstName: 'Ana',
      lastInitial: 'R',
      bio: 'Camarera',
      photoUrl: GOOGLE,
      positions: ['SERVER'],
      cuisineTypes: ['CRIOLLA'],
      townCodes: ['SAN_JUAN'],
      preferredDays: [1, 2],
      preferredBands: ['DINNER'],
      maxHoursPerWeek: 30,
      minHourlyCents: 1250,
      minShiftMinutes: 240,
      maxShiftMinutes: 480,
      discoverable: true,
    });
    expect(body).not.toHaveProperty('userId');
    expect(body).not.toHaveProperty('phoneVerified');
  });

  it('refuses when the user has no Google image (the button is hidden in that case)', async () => {
    state.googleImage = null;

    await expect(applyGooglePhoto()).resolves.toEqual({ ok: false, code: 'NO_GOOGLE_PHOTO' });
    expect(state.putMyProfile).not.toHaveBeenCalled();
  });

  it('refuses a stored image whose host fails the image policy', async () => {
    state.googleImage = 'https://evil.example.com/avatar.png';

    await expect(applyGooglePhoto()).resolves.toEqual({ ok: false, code: 'NO_GOOGLE_PHOTO' });
    expect(state.putMyProfile).not.toHaveBeenCalled();
  });

  it('ignores any URL the client sends: the action takes no input and saves the database value', async () => {
    const attacker = 'https://lh3.googleusercontent.com/a/attacker-chosen=s96-c';
    const formData = new FormData();
    formData.set('photoUrl', attacker);

    // Called as a Server Action would be, with arguments the signature does not declare.
    await (applyGooglePhoto as unknown as (...args: unknown[]) => Promise<unknown>)(formData, attacker);

    const body = state.putMyProfile.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(body.photoUrl).toBe(GOOGLE);
    expect(JSON.stringify(state.putMyProfile.mock.calls)).not.toContain('attacker-chosen');
  });

  it('says to save the profile first when the user has none', async () => {
    state.myProfile.mockRejectedValue(new ServiceError('marketplace', 404, 'NOT_FOUND'));

    await expect(applyGooglePhoto()).resolves.toEqual({ ok: false, code: 'NO_PROFILE' });
    expect(state.putMyProfile).not.toHaveBeenCalled();
  });

  it('enforces requireUser before reading anything', async () => {
    state.requireUser.mockRejectedValue(new Error('NEXT_REDIRECT'));

    await expect(applyGooglePhoto()).rejects.toThrow('NEXT_REDIRECT');
    expect(state.findUnique).not.toHaveBeenCalled();
    expect(state.putMyProfile).not.toHaveBeenCalled();
  });
});

describe('removeProfilePhoto', () => {
  it('sends photoUrl null with the rest of the stored profile', async () => {
    state.myProfile.mockResolvedValue({ ...STORED, photoUrl: GOOGLE });

    const result = await removeProfilePhoto();

    expect(result.ok).toBe(true);
    const body = state.putMyProfile.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(body.photoUrl).toBeNull();
    expect(body.firstName).toBe('Ana');
    expect(body.discoverable).toBe(true);
  });

  it('does not read the Google image', async () => {
    await removeProfilePhoto();
    expect(state.findUnique).not.toHaveBeenCalled();
  });

  it('enforces requireUser', async () => {
    state.requireUser.mockRejectedValue(new Error('NEXT_REDIRECT'));

    await expect(removeProfilePhoto()).rejects.toThrow('NEXT_REDIRECT');
    expect(state.putMyProfile).not.toHaveBeenCalled();
  });
});

describe('uploadProfilePhoto (T1104)', () => {
  const formWith = async (file?: File) => {
    const form = new FormData();
    if (file) form.set('photo', file);
    return form;
  };

  it('stores the image privately and saves the app image URL, keeping every other profile field', async () => {
    const result = await uploadProfilePhoto(await formWith(fileOf(await pngBytes())));

    expect(result.ok).toBe(true);
    const body = state.putMyProfile.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(body.photoUrl).toMatch(new RegExp(`^${ORIGIN}/api/images/photos/[0-9a-f-]{36}$`));
    expect(body.firstName).toBe('Ana');
    expect(blob.files.size).toBe(1);
    expect(repo.rows[0]).toMatchObject({ kind: 'PHOTO', subjectId: USER_ID, uploadedBy: USER_ID });
    // No Blob URL anywhere in what is saved or returned.
    expect(JSON.stringify([state.putMyProfile.mock.calls, result])).not.toMatch(/blob\.vercel-storage|vercel_blob/);
  });

  it('refuses a non-image (by magic bytes) and stores nothing', async () => {
    const html = fileOf(new TextEncoder().encode('<html></html>'), 'yo.jpg', 'image/jpeg');
    await expect(uploadProfilePhoto(await formWith(html))).resolves.toEqual({ ok: false, code: 'BAD_TYPE' });
    expect(state.putMyProfile).not.toHaveBeenCalled();
    expect(blob.files.size).toBe(0);
  });

  it('says uploads are disabled when there is no Blob store', async () => {
    state.uploads = { repo, blob: null, origin: ORIGIN, now: () => new Date() };
    await expect(uploadProfilePhoto(await formWith(fileOf(await pngBytes())))).resolves.toEqual({ ok: false, code: 'UPLOADS_DISABLED' });
  });

  it('deletes the previous upload on replace, and on "Quitar foto"', async () => {
    await uploadProfilePhoto(await formWith(fileOf(await pngBytes())));
    await uploadProfilePhoto(await formWith(fileOf(await pngBytes())));
    expect(blob.files.size).toBe(1);
    expect(blob.deleted).toHaveLength(1);

    await removeProfilePhoto();
    expect(blob.files.size).toBe(0);
    expect(await repo.liveFor('PHOTO', USER_ID)).toEqual([]);
  });

  it('without a saved profile: NO_PROFILE and the new blob is removed again', async () => {
    state.myProfile.mockRejectedValue(new ServiceError('marketplace', 404, 'NOT_FOUND'));
    await expect(uploadProfilePhoto(await formWith(fileOf(await pngBytes())))).resolves.toEqual({ ok: false, code: 'NO_PROFILE' });
    expect(blob.files.size).toBe(0);
  });

  it('an empty form is NO_FILE', async () => {
    await expect(uploadProfilePhoto(new FormData())).resolves.toEqual({ ok: false, code: 'NO_FILE' });
  });

  it('enforces requireUser before reading the file', async () => {
    state.requireUser.mockRejectedValue(new Error('NEXT_REDIRECT'));
    await expect(uploadProfilePhoto(await formWith(fileOf(await pngBytes())))).rejects.toThrow('NEXT_REDIRECT');
    expect(repo.rows).toHaveLength(0);
  });
});

describe('saveMyProfile photoUrl (T1104)', () => {
  /** What the profile form sends: the editable fields only. */
  const input = {
    firstName: STORED.firstName,
    lastInitial: STORED.lastInitial,
    bio: STORED.bio,
    positions: STORED.positions,
    townCodes: STORED.townCodes,
    preferredDays: STORED.preferredDays,
    preferredBands: STORED.preferredBands,
    maxHoursPerWeek: STORED.maxHoursPerWeek,
    minHourlyCents: STORED.minHourlyCents,
    minShiftMinutes: STORED.minShiftMinutes,
    maxShiftMinutes: STORED.maxShiftMinutes,
    discoverable: STORED.discoverable,
  };

  it("refuses someone else's upload URL", async () => {
    const other = `${ORIGIN}/api/images/photos/3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b`;
    await repo.reserve({ id: '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b', kind: 'PHOTO', subjectId: 'someone-else', uploadedBy: 'someone-else', now: new Date() }, 10);
    await expect(saveMyProfile({ ...input, photoUrl: other })).resolves.toEqual({ ok: false, code: 'INVALID_INPUT' });
    expect(state.putMyProfile).not.toHaveBeenCalled();
  });

  it("accepts the caller's own upload URL and non-upload URLs", async () => {
    const id = '9b2f4c1e-8d3a-4f6b-9c2d-1e5a7b8c9d0e';
    await repo.reserve({ id, kind: 'PHOTO', subjectId: USER_ID, uploadedBy: USER_ID, now: new Date() }, 10);
    await expect(saveMyProfile({ ...input, photoUrl: `${ORIGIN}/api/images/photos/${id}` })).resolves.toMatchObject({ ok: true });
    await expect(saveMyProfile({ ...input, photoUrl: GOOGLE })).resolves.toMatchObject({ ok: true });
  });
});

describe('saveMyProfile cuisine types (T1700)', () => {
  const input = {
    firstName: STORED.firstName,
    lastInitial: STORED.lastInitial,
    bio: STORED.bio,
    positions: STORED.positions,
    townCodes: STORED.townCodes,
    preferredDays: STORED.preferredDays,
    preferredBands: STORED.preferredBands,
    maxHoursPerWeek: STORED.maxHoursPerWeek,
    minHourlyCents: STORED.minHourlyCents,
    minShiftMinutes: STORED.minShiftMinutes,
    maxShiftMinutes: STORED.maxShiftMinutes,
    discoverable: STORED.discoverable,
  };

  it('sends up to 5 cuisines to Marketplace', async () => {
    const five = ['CRIOLLA', 'MARISCOS', 'BAR', 'FUSION', 'ITALIANA'];
    await expect(saveMyProfile({ ...input, cuisineTypes: five })).resolves.toMatchObject({ ok: true });
    expect(state.putMyProfile).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ cuisineTypes: five }));
  });

  it('refuses a phone number in "Sobre mí" with its own code, before any call; years in the bio are fine (T1705 review)', async () => {
    await expect(saveMyProfile({ ...input, bio: 'Llámame al 787-555-0100' })).resolves.toEqual({ ok: false, code: 'BIO_PHONE' });
    expect(state.putMyProfile).not.toHaveBeenCalled();
    await expect(saveMyProfile({ ...input, bio: 'Cinco años, 2019-2023' })).resolves.toMatchObject({ ok: true });
  });

  it('refuses a 6th cuisine or an unknown one before any call', async () => {
    const six = ['CRIOLLA', 'MARISCOS', 'BAR', 'FUSION', 'ITALIANA', 'MEXICANA'];
    await expect(saveMyProfile({ ...input, cuisineTypes: six })).resolves.toEqual({ ok: false, code: 'INVALID_INPUT' });
    await expect(saveMyProfile({ ...input, cuisineTypes: ['SUSHI'] })).resolves.toEqual({ ok: false, code: 'INVALID_INPUT' });
    expect(state.putMyProfile).not.toHaveBeenCalled();
  });

  it('a photo change sends the stored cuisines back unchanged', async () => {
    await removeProfilePhoto();
    expect(state.putMyProfile).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ cuisineTypes: ['CRIOLLA'], photoUrl: null }));
  });
});
