// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { esPR } from '@mesero/ui/i18n';
import { LogoSection } from './LogoSection';

const mocks = vi.hoisted(() => ({ uploadRestaurantLogo: vi.fn(), removeRestaurantLogo: vi.fn() }));
vi.mock('../../actions/restaurants', () => ({
  uploadRestaurantLogo: mocks.uploadRestaurantLogo,
  removeRestaurantLogo: mocks.removeRestaurantLogo,
}));

const L = esPR.owner.logo;
const LOGO = 'https://app.mesero.test/api/images/logos/3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';
const png = (bytes = 10) => new File([new Uint8Array(bytes)], 'logo.png', { type: 'image/png' });

describe('LogoSection (T1104)', () => {
  beforeEach(() => {
    mocks.uploadRestaurantLogo.mockReset().mockResolvedValue({ ok: true, logoUrl: LOGO });
    mocks.removeRestaurantLogo.mockReset().mockResolvedValue({ ok: true, logoUrl: null });
  });
  afterEach(() => cleanup());

  it('uploads the chosen file for this restaurant and shows the new logo', async () => {
    const user = userEvent.setup();
    render(<LogoSection restaurantId="r1" restaurantName="La Fonda" logoUrl={null} uploadsEnabled />);
    expect(screen.getByRole('img', { name: 'La Fonda' })).toHaveTextContent('LF');

    await user.upload(screen.getByTestId('logo-file'), png());

    await waitFor(() => expect(screen.getByText(L.uploaded)).toBeInTheDocument());
    expect(mocks.uploadRestaurantLogo.mock.calls[0]?.[0]).toBe('r1');
    expect((mocks.uploadRestaurantLogo.mock.calls[0]?.[1] as FormData).get('logo')).toBeInstanceOf(File);
    expect(screen.getByRole('img', { name: 'La Fonda' })).toHaveAttribute('src', LOGO);
  });

  it('Quitar logo clears it; a server refusal is shown as is', async () => {
    const user = userEvent.setup();
    render(<LogoSection restaurantId="r1" restaurantName="La Fonda" logoUrl={LOGO} uploadsEnabled />);
    await user.click(screen.getByRole('button', { name: L.remove }));
    await waitFor(() => expect(screen.getByText(L.removed)).toBeInTheDocument());
    expect(mocks.removeRestaurantLogo).toHaveBeenCalledWith('r1');

    mocks.uploadRestaurantLogo.mockResolvedValueOnce({ ok: false, error: L.errors.BAD_TYPE });
    await user.upload(screen.getByTestId('logo-file'), png());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(L.errors.BAD_TYPE));
  });

  it('refuses files over 2 MB locally, and is disabled with a message without a Blob store', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<LogoSection restaurantId="r1" restaurantName="La Fonda" logoUrl={null} uploadsEnabled />);
    await user.upload(screen.getByTestId('logo-file'), png(2 * 1024 * 1024 + 1));
    expect(screen.getByRole('alert')).toHaveTextContent(L.errors.TOO_LARGE);
    expect(mocks.uploadRestaurantLogo).not.toHaveBeenCalled();
    unmount();

    render(<LogoSection restaurantId="r1" restaurantName="La Fonda" logoUrl={null} uploadsEnabled={false} />);
    expect(screen.getByRole('button', { name: L.upload })).toBeDisabled();
    expect(screen.getByText(L.errors.UPLOADS_DISABLED)).toBeInTheDocument();
  });
});
