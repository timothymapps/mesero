// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SharingToggles } from './SharingToggles';

const mocks = vi.hoisted(() => ({ share: vi.fn(), unshare: vi.fn() }));

vi.mock('./actions', () => ({
  shareAvailability: mocks.share,
  unshareAvailability: mocks.unshare,
}));

const restaurants = [
  { restaurantId: 'r1', name: 'Bistró Uno' },
  { restaurantId: 'r2', name: 'Café Dos' },
];

describe('SharingToggles', () => {
  beforeEach(() => {
    mocks.share.mockReset();
    mocks.unshare.mockReset();
    mocks.share.mockResolvedValue({ ok: true, data: undefined });
    mocks.unshare.mockResolvedValue({ ok: true, data: undefined });
  });

  afterEach(() => {
    cleanup();
  });

  it('reflects the stored sharing state per restaurant', () => {
    render(<SharingToggles restaurants={restaurants} sharedWith={['r1']} />);

    expect(screen.getByRole('switch', { name: 'Compartir con Bistró Uno' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Compartir con Café Dos' })).not.toBeChecked();
  });

  it('shares when an off switch is turned on', async () => {
    const user = userEvent.setup();
    render(<SharingToggles restaurants={restaurants} sharedWith={['r1']} />);

    await user.click(screen.getByRole('switch', { name: 'Compartir con Café Dos' }));

    expect(mocks.share).toHaveBeenCalledWith('r2');
    expect(mocks.unshare).not.toHaveBeenCalled();
    expect(screen.getByRole('switch', { name: 'Compartir con Café Dos' })).toBeChecked();
  });

  it('unshares when an on switch is turned off', async () => {
    const user = userEvent.setup();
    render(<SharingToggles restaurants={restaurants} sharedWith={['r1']} />);

    await user.click(screen.getByRole('switch', { name: 'Compartir con Bistró Uno' }));

    expect(mocks.unshare).toHaveBeenCalledWith('r1');
    expect(mocks.share).not.toHaveBeenCalled();
    expect(screen.getByRole('switch', { name: 'Compartir con Bistró Uno' })).not.toBeChecked();
  });

  it('reverts the switch and shows a Spanish error when the change fails', async () => {
    const user = userEvent.setup();
    mocks.share.mockResolvedValue({ ok: false, code: 'NOT_FOUND' });
    render(<SharingToggles restaurants={restaurants} sharedWith={[]} />);

    await user.click(screen.getByRole('switch', { name: 'Compartir con Café Dos' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos el restaurante.');
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'Compartir con Café Dos' })).not.toBeChecked(),
    );
  });
});
