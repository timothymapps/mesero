// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { esPR } from '@mesero/ui/i18n';
import { GallerySection } from './GallerySection';

const mocks = vi.hoisted(() => ({ uploadGalleryPhoto: vi.fn(), removeGalleryPhoto: vi.fn(), reorderGalleryPhotos: vi.fn() }));
vi.mock('./gallery-actions', () => mocks);
vi.mock('./actions', () => ({ applyGooglePhoto: vi.fn(), removeProfilePhoto: vi.fn(), uploadProfilePhoto: vi.fn() }));

const P = esPR.me.profile;
const G = P.gallery;
const A = 'http://localhost:3000/api/images/gallery/9b2f4c1e-8d3a-4f6b-9c2d-1e5a7b8c9d01';
const B = 'http://localhost:3000/api/images/gallery/9b2f4c1e-8d3a-4f6b-9c2d-1e5a7b8c9d02';
const alt = (n: number, total: number) => G.photoAlt.replace('{n}', String(n)).replace('{total}', String(total));

describe('GallerySection (T1701)', () => {
  beforeEach(() => {
    mocks.uploadGalleryPhoto.mockReset().mockResolvedValue({ ok: true, data: { galleryUrls: [A] } });
    mocks.removeGalleryPhoto.mockReset().mockResolvedValue({ ok: true, data: { galleryUrls: [B] } });
    mocks.reorderGalleryPhotos.mockReset().mockResolvedValue({ ok: true, data: { galleryUrls: [B, A] } });
  });
  afterEach(() => cleanup());

  it('shows the empty state and an enabled "Añadir foto"', () => {
    render(<GallerySection galleryUrls={[]} />);
    expect(screen.getByText(G.none)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: G.add })).toBeEnabled();
  });

  it('uploads the picked file and shows the new photo', async () => {
    const user = userEvent.setup();
    render(<GallerySection galleryUrls={[]} />);
    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'yo.png', { type: 'image/png' });
    await user.upload(screen.getByTestId('gallery-file'), file);
    await waitFor(() => expect(screen.getByText(G.added)).toBeInTheDocument());
    const form = mocks.uploadGalleryPhoto.mock.calls[0]?.[0] as FormData;
    expect(form.get('photo')).toBeInstanceOf(File);
    expect(screen.getByRole('img', { name: alt(1, 1) })).toHaveAttribute('src', A);
  });

  it('with 2 photos, "Añadir foto" is disabled and says why', () => {
    render(<GallerySection galleryUrls={[A, B]} />);
    expect(screen.getByRole('button', { name: G.add })).toBeDisabled();
    expect(screen.getByText(G.full)).toBeInTheDocument();
  });

  it('refuses a file over 2 MB before calling the server', async () => {
    const user = userEvent.setup();
    render(<GallerySection galleryUrls={[]} />);
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' });
    await user.upload(screen.getByTestId('gallery-file'), big);
    expect(screen.getByRole('alert')).toHaveTextContent(P.errors.TOO_LARGE);
    expect(mocks.uploadGalleryPhoto).not.toHaveBeenCalled();
  });

  it('removes and reorders with the photo URLs', async () => {
    const user = userEvent.setup();
    render(<GallerySection galleryUrls={[A, B]} />);
    await user.click(screen.getByRole('button', { name: `${G.moveDown}: ${alt(1, 2)}` }));
    expect(mocks.reorderGalleryPhotos).toHaveBeenCalledWith([B, A]);
    await waitFor(() => expect(screen.getByText(G.reordered)).toBeInTheDocument());
    expect(screen.getAllByRole('img').map((i) => i.getAttribute('src'))).toEqual([B, A]);

    await user.click(screen.getByRole('button', { name: `${G.remove}: ${alt(2, 2)}` }));
    expect(mocks.removeGalleryPhoto).toHaveBeenCalledWith(A);
    await waitFor(() => expect(screen.getByText(G.removed)).toBeInTheDocument());
  });

  it('shows a server refusal in Spanish (limit reached)', async () => {
    mocks.uploadGalleryPhoto.mockResolvedValue({ ok: false, code: 'LIMIT_REACHED' });
    const user = userEvent.setup();
    render(<GallerySection galleryUrls={[A]} />);
    await user.upload(screen.getByTestId('gallery-file'), new File([new Uint8Array([1])], 'a.png', { type: 'image/png' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(P.errors.LIMIT_REACHED));
  });

  it('disables uploads without a Blob store', () => {
    render(<GallerySection galleryUrls={[]} uploadsEnabled={false} />);
    expect(screen.getByRole('button', { name: G.add })).toBeDisabled();
    expect(screen.getByText(P.errors.UPLOADS_DISABLED)).toBeInTheDocument();
  });
});
