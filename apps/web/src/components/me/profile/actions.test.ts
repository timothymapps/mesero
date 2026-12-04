import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerProfileDto } from '@mesero/contracts';

// Stubs only: no database, no marketplace. `state.googleImage` is what User.image holds for the session user.
const state = vi.hoisted(() => ({
  googleImage: null as string | null,
  findUnique: vi.fn(),
  myProfile: vi.fn(),
  putMyProfile: vi.fn(),
  requireUser: vi.fn(),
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

const { removeProfilePhoto, applyGooglePhoto } = await import('./actions');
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

beforeEach(() => {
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
