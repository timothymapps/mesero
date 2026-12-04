// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  loadStripe: vi.fn(),
  confirmSetup: vi.fn(),
  startCardSetupAction: vi.fn(),
  finishCardSetupAction: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }));
vi.mock('@stripe/stripe-js', () => ({ loadStripe: m.loadStripe }));
vi.mock('@stripe/react-stripe-js', () => ({
  // The real Elements provides the context; the test only needs its children rendered.
  Elements: ({ children }: { children: unknown }) => children,
  PaymentElement: () => null,
  useStripe: () => ({ confirmSetup: m.confirmSetup }),
  useElements: () => ({}),
}));
vi.mock('./actions', () => ({
  startCardSetupAction: m.startCardSetupAction,
  finishCardSetupAction: m.finishCardSetupAction,
}));

import { CardForm } from './CardForm';

const R = '11111111-1111-4111-8111-111111111111';

describe('CardForm', () => {
  const original = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    m.startCardSetupAction.mockResolvedValue({ ok: true, clientSecret: 'seti_1_secret_x' });
    m.loadStripe.mockResolvedValue(null);
  });
  afterEach(() => {
    cleanup();
    if (original === undefined) delete process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = original;
  });

  it('with no publishable key shows the unavailable message and never loads Stripe', () => {
    delete process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
    render(<CardForm restaurantId={R} hasCard={false} />);
    expect(screen.getByText('El pago con tarjeta no está disponible en este momento. Intenta más tarde.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(m.loadStripe).not.toHaveBeenCalled();
  });

  it('with a live key shows the unavailable message and never loads Stripe', () => {
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = 'pk_live_abc';
    render(<CardForm restaurantId={R} hasCard={true} />);
    expect(screen.getByText('El pago con tarjeta no está disponible en este momento. Intenta más tarde.')).toBeInTheDocument();
    expect(m.loadStripe).not.toHaveBeenCalled();
    expect(m.startCardSetupAction).not.toHaveBeenCalled();
  });

  it('with a test key opens the form on click, loading Stripe with that key', async () => {
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = 'pk_test_abc';
    const user = userEvent.setup();
    render(<CardForm restaurantId={R} hasCard={true} />);
    expect(m.loadStripe).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cambiar tarjeta' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar tarjeta' })).toBeInTheDocument());
    expect(m.startCardSetupAction).toHaveBeenCalledWith(R);
    expect(m.loadStripe).toHaveBeenCalledWith('pk_test_abc');
  });

  it('a confirmed setup saves through the server action and refreshes the page', async () => {
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = 'pk_test_abc';
    m.confirmSetup.mockResolvedValue({ error: undefined, setupIntent: { id: 'seti_123' } });
    m.finishCardSetupAction.mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    render(<CardForm restaurantId={R} hasCard={false} />);
    await user.click(screen.getByRole('button', { name: 'Añadir tarjeta' }));
    await user.click(await screen.findByRole('button', { name: 'Guardar tarjeta' }));
    await waitFor(() => expect(m.refresh).toHaveBeenCalledTimes(1));
    expect(m.confirmSetup).toHaveBeenCalledWith(expect.objectContaining({ redirect: 'if_required' }));
    expect(m.finishCardSetupAction).toHaveBeenCalledWith(R, 'seti_123');
  });

  it('shows Stripe\'s message when confirmSetup fails and does not save', async () => {
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = 'pk_test_abc';
    m.confirmSetup.mockResolvedValue({ error: { message: 'Your card was declined.' } });
    const user = userEvent.setup();
    render(<CardForm restaurantId={R} hasCard={false} />);
    await user.click(screen.getByRole('button', { name: 'Añadir tarjeta' }));
    await user.click(await screen.findByRole('button', { name: 'Guardar tarjeta' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your card was declined.');
    expect(m.finishCardSetupAction).not.toHaveBeenCalled();
    expect(m.refresh).not.toHaveBeenCalled();
  });

  it('a failed setup start shows the Spanish copy and no service text', async () => {
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = 'pk_test_abc';
    m.startCardSetupAction.mockResolvedValue({ ok: false, code: 'UNAVAILABLE' });
    const user = userEvent.setup();
    render(<CardForm restaurantId={R} hasCard={false} />);
    await user.click(screen.getByRole('button', { name: 'Añadir tarjeta' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos preparar el formulario de tarjeta.');
    expect(m.loadStripe).not.toHaveBeenCalled();
  });
});
