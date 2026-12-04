// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { esPR } from '@mesero/ui/i18n';
import { PhotoSection } from './PhotoSection';

const mocks = vi.hoisted(() => ({ applyGooglePhoto: vi.fn(), removeProfilePhoto: vi.fn(), uploadProfilePhoto: vi.fn() }));

vi.mock('./actions', () => ({
  applyGooglePhoto: mocks.applyGooglePhoto,
  removeProfilePhoto: mocks.removeProfilePhoto,
  uploadProfilePhoto: mocks.uploadProfilePhoto,
}));

const P = esPR.me.profile;
const GOOGLE = 'https://lh3.googleusercontent.com/a/ACg8ocK-photo=s96-c';
const UPLOADED = 'http://localhost:3000/api/images/photos/9b2f4c1e-8d3a-4f6b-9c2d-1e5a7b8c9d0e';

describe('PhotoSection', () => {
  beforeEach(() => {
    mocks.applyGooglePhoto.mockReset().mockResolvedValue({ ok: true, data: { photoUrl: GOOGLE } });
    mocks.removeProfilePhoto.mockReset().mockResolvedValue({ ok: true, data: { photoUrl: null } });
    mocks.uploadProfilePhoto.mockReset().mockResolvedValue({ ok: true, data: { photoUrl: UPLOADED } });
  });

  afterEach(() => {
    cleanup();
  });

  it('shows the Google button only when a Google photo is available', () => {
    const { unmount } = render(<PhotoSection photoUrl={null} name="Ana Rivera" googlePhotoAvailable={false} />);
    expect(screen.queryByRole('button', { name: P.applyGooglePhoto })).not.toBeInTheDocument();
    unmount();

    render(<PhotoSection photoUrl={null} name="Ana Rivera" googlePhotoAvailable />);
    expect(screen.getByRole('button', { name: P.applyGooglePhoto })).toBeInTheDocument();
  });

  it('shows Quitar foto only when there is a saved photo', () => {
    const { unmount } = render(<PhotoSection photoUrl={null} name="Ana Rivera" googlePhotoAvailable={false} />);
    expect(screen.queryByRole('button', { name: P.removePhoto })).not.toBeInTheDocument();
    unmount();

    render(<PhotoSection photoUrl={GOOGLE} name="Ana Rivera" googlePhotoAvailable={false} />);
    expect(screen.getByRole('button', { name: P.removePhoto })).toBeInTheDocument();
  });

  it('shows the current photo at size 64 and initials when there is none', () => {
    const { unmount } = render(<PhotoSection photoUrl={GOOGLE} name="Ana Rivera" googlePhotoAvailable={false} />);
    const img = screen.getByRole('img', { name: 'Ana Rivera' });
    expect(img.tagName).toBe('IMG');
    expect(img).toHaveAttribute('width', '64');
    unmount();

    render(<PhotoSection photoUrl={null} name="Ana Rivera" googlePhotoAvailable={false} />);
    expect(screen.getByRole('img', { name: 'Ana Rivera' })).toHaveTextContent('AR');
  });

  it('saves the Google photo with the action and shows the new picture', async () => {
    const user = userEvent.setup();
    render(<PhotoSection photoUrl={null} name="Ana Rivera" googlePhotoAvailable />);

    await user.click(screen.getByRole('button', { name: P.applyGooglePhoto }));

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(P.photoUpdated));
    expect(mocks.applyGooglePhoto).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('img', { name: 'Ana Rivera' })).toHaveAttribute('src', GOOGLE);
  });

  it('sends Quitar foto to the removal action and clears the picture', async () => {
    const user = userEvent.setup();
    render(<PhotoSection photoUrl={GOOGLE} name="Ana Rivera" googlePhotoAvailable={false} />);

    await user.click(screen.getByRole('button', { name: P.removePhoto }));

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(P.photoRemoved));
    expect(mocks.removeProfilePhoto).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: P.removePhoto })).not.toBeInTheDocument();
  });

  it('shows the Spanish message for a refused action code', async () => {
    mocks.applyGooglePhoto.mockResolvedValue({ ok: false, code: 'NO_PROFILE' });
    const user = userEvent.setup();
    render(<PhotoSection photoUrl={null} name="Ana Rivera" googlePhotoAvailable />);

    await user.click(screen.getByRole('button', { name: P.applyGooglePhoto }));

    expect(await screen.findByRole('alert')).toHaveTextContent(P.errors.NO_PROFILE);
  });

  describe('Subir foto (T1104)', () => {
    const png = (bytes = 10) => new File([new Uint8Array(bytes)], 'yo.png', { type: 'image/png' });

    it('is shown to everyone (phone-only accounts too) and sends the chosen file as `photo`', async () => {
      const user = userEvent.setup();
      render(<PhotoSection photoUrl={null} name="Ana Rivera" googlePhotoAvailable={false} />);
      expect(screen.getByRole('button', { name: P.uploadPhoto })).toBeEnabled();

      await user.upload(screen.getByTestId('photo-file'), png());

      await waitFor(() => expect(screen.getByText(P.photoUploaded)).toBeInTheDocument());
      const form = mocks.uploadProfilePhoto.mock.calls[0]?.[0] as FormData;
      expect(form.get('photo')).toBeInstanceOf(File);
      expect(screen.getByRole('img', { name: 'Ana Rivera' })).toHaveAttribute('src', UPLOADED);
    });

    it('refuses a file over 2 MB before calling the server', async () => {
      const user = userEvent.setup();
      render(<PhotoSection photoUrl={null} name="Ana Rivera" googlePhotoAvailable={false} />);
      await user.upload(screen.getByTestId('photo-file'), png(2 * 1024 * 1024 + 1));
      expect(screen.getByRole('alert')).toHaveTextContent(P.errors.TOO_LARGE);
      expect(mocks.uploadProfilePhoto).not.toHaveBeenCalled();
    });

    it('shows the server refusal in Spanish (type by magic bytes, rate limit)', async () => {
      const user = userEvent.setup();
      mocks.uploadProfilePhoto.mockResolvedValueOnce({ ok: false, code: 'BAD_TYPE' });
      render(<PhotoSection photoUrl={null} name="Ana Rivera" googlePhotoAvailable={false} />);
      await user.upload(screen.getByTestId('photo-file'), png());
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(P.errors.BAD_TYPE));
    });

    it('is disabled with a clear message when uploads are not configured', () => {
      render(<PhotoSection photoUrl={null} name="Ana Rivera" googlePhotoAvailable={false} uploadsEnabled={false} />);
      expect(screen.getByRole('button', { name: P.uploadPhoto })).toBeDisabled();
      expect(screen.getByText(P.errors.UPLOADS_DISABLED)).toBeInTheDocument();
    });
  });
});
