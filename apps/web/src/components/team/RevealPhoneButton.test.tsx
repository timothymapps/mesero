// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { revealPhoneAction } from '../../actions/contact';
import { RevealPhoneButton } from './RevealPhoneButton';

vi.mock('../../actions/contact', () => ({ revealPhoneAction: vi.fn() }));

const revealMock = vi.mocked(revealPhoneAction);

describe('RevealPhoneButton', () => {
  beforeEach(() => {
    revealMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows the number only after the owner clicks', async () => {
    revealMock.mockResolvedValueOnce({ ok: true, phoneE164: '+17875550123' });
    const user = userEvent.setup();
    render(<RevealPhoneButton restaurantId="r1" workerUserId="u1" />);

    expect(screen.queryByText('+17875550123')).not.toBeInTheDocument();
    expect(revealMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Ver teléfono' }));

    expect(revealMock).toHaveBeenCalledWith({ restaurantId: 'r1', workerUserId: 'u1' });
    const link = await screen.findByRole('link', { name: '+17875550123' });
    expect(link).toHaveAttribute('href', 'tel:+17875550123');
  });

  it('shows "No disponible" when the reveal is refused', async () => {
    revealMock.mockResolvedValueOnce({ ok: false });
    const user = userEvent.setup();
    render(<RevealPhoneButton restaurantId="r1" workerUserId="u1" />);

    await user.click(screen.getByRole('button', { name: 'Ver teléfono' }));

    expect(await screen.findByText('No disponible')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
