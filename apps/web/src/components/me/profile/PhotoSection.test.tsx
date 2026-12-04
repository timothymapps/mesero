// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { esPR } from '@mesero/ui/i18n';
import { PhotoSection } from './PhotoSection';

const mocks = vi.hoisted(() => ({ useGooglePhoto: vi.fn(), removeProfilePhoto: vi.fn() }));

vi.mock('./actions', () => ({ useGooglePhoto: mocks.useGooglePhoto, removeProfilePhoto: mocks.removeProfilePhoto }));

const P = esPR.me.profile;
const GOOGLE = 'https://lh3.googleusercontent.com/a/ACg8ocK-photo=s96-c';

describe('PhotoSection', () => {
  beforeEach(() => {
    mocks.useGooglePhoto.mockReset().mockResolvedValue({ ok: true, data: { photoUrl: GOOGLE } });
    mocks.removeProfilePhoto.mockReset().mockResolvedValue({ ok: true, data: { photoUrl: null } });
  });

  afterEach(() => {
    cleanup();
  });

  it('shows the Google button only when a Google photo is available', () => {
    const { unmount } = render(<PhotoSection photoUrl={null} name="Ana Rivera" googlePhotoAvailable={false} />);
    expect(screen.queryByRole('button', { name: P.useGooglePhoto })).not.toBeInTheDocument();
    unmount();

    render(<PhotoSection photoUrl={null} name="Ana Rivera" googlePhotoAvailable />);
    expect(screen.getByRole('button', { name: P.useGooglePhoto })).toBeInTheDocument();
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

    await user.click(screen.getByRole('button', { name: P.useGooglePhoto }));

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(P.photoUpdated));
    expect(mocks.useGooglePhoto).toHaveBeenCalledTimes(1);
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
    mocks.useGooglePhoto.mockResolvedValue({ ok: false, code: 'NO_PROFILE' });
    const user = userEvent.setup();
    render(<PhotoSection photoUrl={null} name="Ana Rivera" googlePhotoAvailable />);

    await user.click(screen.getByRole('button', { name: P.useGooglePhoto }));

    expect(await screen.findByRole('alert')).toHaveTextContent(P.errors.NO_PROFILE);
  });
});
