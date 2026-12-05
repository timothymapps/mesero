// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { esPR } from '@mesero/ui/i18n';
import { RestaurantPhotosSection } from './RestaurantPhotosSection';

const mocks = vi.hoisted(() => ({ uploadRestaurantImage: vi.fn(), removeRestaurantImage: vi.fn() }));
vi.mock('../../actions/restaurant-photos', () => mocks);

const F = esPR.owner.photos;
const R = 'r-1';
const P1 = 'http://localhost:3000/api/images/places/9b2f4c1e-8d3a-4f6b-9c2d-1e5a7b8c9d01';
const P2 = 'http://localhost:3000/api/images/places/9b2f4c1e-8d3a-4f6b-9c2d-1e5a7b8c9d02';
const MENU = 'http://localhost:3000/api/images/menus/9b2f4c1e-8d3a-4f6b-9c2d-1e5a7b8c9d03';
const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'a.png', { type: 'image/png' });
const placeAlt = (n: number) => F.placeAlt.replace('{n}', String(n));

describe('RestaurantPhotosSection (T1701)', () => {
  beforeEach(() => {
    mocks.uploadRestaurantImage.mockReset().mockResolvedValue({ ok: true, placePhotoUrls: [P1], menuUrl: null });
    mocks.removeRestaurantImage.mockReset().mockResolvedValue({ ok: true, placePhotoUrls: [], menuUrl: null });
  });
  afterEach(() => cleanup());

  it('titles the section "Fotos y menú" and warns not to include personal phone numbers in the menu', () => {
    render(<RestaurantPhotosSection restaurantId={R} placePhotoUrls={[]} menuUrl={null} uploadsEnabled />);
    expect(screen.getByRole('heading', { name: F.title })).toBeInTheDocument();
    expect(screen.getByText(F.menuHelp)).toBeInTheDocument();
    expect(F.menuHelp).toMatch(/teléfono/i);
    expect(screen.getByText(F.placeNone)).toBeInTheDocument();
    expect(screen.getByText(F.menuNone)).toBeInTheDocument();
  });

  it('adds a place photo (no replace)', async () => {
    const user = userEvent.setup();
    render(<RestaurantPhotosSection restaurantId={R} placePhotoUrls={[]} menuUrl={null} uploadsEnabled />);
    await user.click(screen.getByRole('button', { name: F.addPlace }));
    await user.upload(screen.getByTestId('restaurant-photo-file'), png());
    await waitFor(() => expect(screen.getByText(F.uploaded)).toBeInTheDocument());
    const [id, kind, form, replace] = mocks.uploadRestaurantImage.mock.calls[0] ?? [];
    expect([id, kind, replace]).toEqual([R, 'PLACE', null]);
    expect((form as FormData).get('photo')).toBeInstanceOf(File);
    expect(screen.getByRole('img', { name: placeAlt(1) })).toHaveAttribute('src', P1);
  });

  it('with 2 place photos "Añadir" is disabled; "Reemplazar" sends the replaced URL', async () => {
    mocks.uploadRestaurantImage.mockResolvedValue({ ok: true, placePhotoUrls: [P1, P2], menuUrl: null });
    const user = userEvent.setup();
    render(<RestaurantPhotosSection restaurantId={R} placePhotoUrls={[P1, P2]} menuUrl={null} uploadsEnabled />);
    expect(screen.getByRole('button', { name: F.addPlace })).toBeDisabled();
    expect(screen.getByText(F.placeFull)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: `${F.replace}: ${placeAlt(2)}` }));
    await user.upload(screen.getByTestId('restaurant-photo-file'), png());
    await waitFor(() => expect(mocks.uploadRestaurantImage).toHaveBeenCalled());
    expect(mocks.uploadRestaurantImage.mock.calls[0]?.[3]).toBe(P2);
  });

  it('menu: upload when empty; replace and remove when set', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<RestaurantPhotosSection restaurantId={R} placePhotoUrls={[]} menuUrl={null} uploadsEnabled />);
    await user.click(screen.getByRole('button', { name: F.uploadMenu }));
    await user.upload(screen.getByTestId('restaurant-photo-file'), png());
    await waitFor(() => expect(mocks.uploadRestaurantImage).toHaveBeenCalled());
    expect(mocks.uploadRestaurantImage.mock.calls[0]?.slice(0, 2)).toEqual([R, 'MENU']);
    expect(mocks.uploadRestaurantImage.mock.calls[0]?.[3]).toBeNull();
    unmount();

    mocks.uploadRestaurantImage.mockClear().mockResolvedValue({ ok: true, placePhotoUrls: [], menuUrl: MENU });
    render(<RestaurantPhotosSection restaurantId={R} placePhotoUrls={[]} menuUrl={MENU} uploadsEnabled />);
    expect(screen.getByRole('img', { name: F.menuAlt })).toHaveAttribute('src', MENU);
    expect(screen.queryByRole('button', { name: F.uploadMenu })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: `${F.replace}: ${F.menuAlt}` }));
    await user.upload(screen.getByTestId('restaurant-photo-file'), png());
    await waitFor(() => expect(mocks.uploadRestaurantImage).toHaveBeenCalled());
    expect(mocks.uploadRestaurantImage.mock.calls[0]?.[3]).toBe(MENU);

    await user.click(screen.getByRole('button', { name: `${F.remove}: ${F.menuAlt}` }));
    expect(mocks.removeRestaurantImage).toHaveBeenCalledWith(R, 'MENU', MENU);
  });

  it('shows the server error and refuses big files early', async () => {
    mocks.uploadRestaurantImage.mockResolvedValue({ ok: false, error: F.errors.LIMIT_REACHED });
    const user = userEvent.setup();
    render(<RestaurantPhotosSection restaurantId={R} placePhotoUrls={[]} menuUrl={null} uploadsEnabled />);
    await user.click(screen.getByRole('button', { name: F.addPlace }));
    await user.upload(screen.getByTestId('restaurant-photo-file'), png());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(F.errors.LIMIT_REACHED));

    mocks.uploadRestaurantImage.mockClear();
    await user.upload(screen.getByTestId('restaurant-photo-file'), new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' }));
    expect(screen.getByRole('alert')).toHaveTextContent(F.errors.TOO_LARGE);
    expect(mocks.uploadRestaurantImage).not.toHaveBeenCalled();
  });

  it('disables uploads without a Blob store', () => {
    render(<RestaurantPhotosSection restaurantId={R} placePhotoUrls={[]} menuUrl={null} uploadsEnabled={false} />);
    expect(screen.getByRole('button', { name: F.addPlace })).toBeDisabled();
    expect(screen.getByRole('button', { name: F.uploadMenu })).toBeDisabled();
    expect(screen.getByText(F.errors.UPLOADS_DISABLED)).toBeInTheDocument();
  });
});
