// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { esPR } from '@mesero/ui/i18n';

const m = vi.hoisted(() => ({
  loadMyProfile: vi.fn(),
  googlePhotoOf: vi.fn(),
  readPayoutSetup: vi.fn(),
}));

vi.mock('server/payouts/status', () => ({ readPayoutSetup: m.readPayoutSetup }));

vi.mock('server-only', () => ({}));
vi.mock('lib/session', () => ({
  requireUser: vi.fn(async () => ({ id: 'w1', name: 'Ana Rivera', phoneVerified: true, isPlatformAdmin: false })),
}));
vi.mock('components/me/profile/actions', () => ({
  loadMyProfile: m.loadMyProfile,
  removeProfilePhoto: vi.fn(),
  applyGooglePhoto: vi.fn(),
  uploadProfilePhoto: vi.fn(),
}));
// No Blob store in tests: "Subir foto" is shown disabled with its message (T1104).
vi.mock('server/uploads', () => ({ blobStore: () => null }));
vi.mock('components/me/profile/google-photo', () => ({ googlePhotoOf: m.googlePhotoOf }));
// The form has its own tests; here only the page's wiring matters.
vi.mock('components/me/profile/ProfileForm', () => ({ ProfileForm: () => <div>formulario</div> }));

import MyProfilePage from './page';

const P = esPR.me.profile;
const GOOGLE = 'https://lh3.googleusercontent.com/a/ACg8ocK-photo=s96-c';

const SAVED = {
  userId: 'w1',
  firstName: 'Ana',
  lastInitial: 'R',
  bio: null,
  photoUrl: null,
  positions: ['SERVER'],
  townCodes: [],
  preferredDays: [],
  preferredBands: [],
  maxHoursPerWeek: null,
  minHourlyCents: null,
  minShiftMinutes: null,
  maxShiftMinutes: null,
  discoverable: false,
  phoneVerified: true,
  ratingAvg: null,
  ratingCount: 0,
};

async function renderPage() {
  render(await MyProfilePage());
}

describe('Mi perfil payouts note (T1403)', () => {
  beforeEach(() => {
    m.loadMyProfile.mockReset().mockResolvedValue({ ok: true, data: SAVED });
    m.googlePhotoOf.mockReset().mockResolvedValue(null);
    m.readPayoutSetup.mockReset().mockResolvedValue('active');
  });

  afterEach(() => {
    cleanup();
  });

  it.each(['none', 'pending'] as const)('shows the note and a Pagos link when payouts are %s', async (setup) => {
    m.readPayoutSetup.mockResolvedValue(setup);

    await renderPage();

    expect(m.readPayoutSetup).toHaveBeenCalledWith('w1');
    expect(screen.getByText(P.payoutsNote)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Configurar pagos' })).toHaveAttribute('href', '/me/payouts');
  });

  it('shows no note when payouts are active', async () => {
    await renderPage();

    expect(screen.queryByText(P.payoutsNote)).not.toBeInTheDocument();
  });

  it('shows no note when the payments service is unavailable', async () => {
    m.readPayoutSetup.mockResolvedValue('unavailable');

    await renderPage();

    expect(screen.queryByText(P.payoutsNote)).not.toBeInTheDocument();
  });
});

describe('Mi perfil photo', () => {
  beforeEach(() => {
    m.loadMyProfile.mockReset().mockResolvedValue({ ok: true, data: SAVED });
    m.googlePhotoOf.mockReset().mockResolvedValue(null);
    m.readPayoutSetup.mockReset().mockResolvedValue('active');
  });

  afterEach(() => {
    cleanup();
  });

  it('shows the Google button when the user has a profile and a Google photo', async () => {
    m.googlePhotoOf.mockResolvedValue(GOOGLE);

    await renderPage();

    expect(m.googlePhotoOf).toHaveBeenCalledWith('w1');
    expect(screen.getByRole('button', { name: P.applyGooglePhoto })).toBeInTheDocument();
  });

  it('hides the Google button when the user has no Google photo', async () => {
    await renderPage();

    expect(screen.queryByRole('button', { name: P.applyGooglePhoto })).not.toBeInTheDocument();
  });

  it('hides the Google button and skips the lookup before a profile is saved', async () => {
    m.loadMyProfile.mockResolvedValue({ ok: true, data: null });
    m.googlePhotoOf.mockResolvedValue(GOOGLE);

    await renderPage();

    expect(m.googlePhotoOf).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: P.applyGooglePhoto })).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Ana Rivera' })).toHaveTextContent('AR');
  });

  it('shows the saved photo at the top of the page', async () => {
    m.loadMyProfile.mockResolvedValue({ ok: true, data: { ...SAVED, photoUrl: GOOGLE } });

    await renderPage();

    expect(screen.getByRole('img', { name: 'Ana Rivera' })).toHaveAttribute('src', GOOGLE);
    expect(screen.getByRole('button', { name: P.removePhoto })).toBeInTheDocument();
  });
});
