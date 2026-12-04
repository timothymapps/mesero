// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { OfferDto } from '@mesero/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./owner-actions', () => ({ respondToApplicationAction: vi.fn() }));
vi.mock('./worker-actions', () => ({ respondToOfferAction: vi.fn(), applyToPostingAction: vi.fn() }));

import { RestaurantOfferCard, WorkerOfferCard } from './OfferCards';

const WORKER_ID = 'worker-abc-77';

function offer(over: Partial<OfferDto>): OfferDto {
  return {
    id: 'o1',
    postingId: 'p1',
    kind: 'APPLICATION',
    restaurantId: 'r1',
    workerUserId: WORKER_ID,
    status: 'APPLIED',
    hourlyRateCents: 1800,
    tipPolicy: 'POOLED',
    message: null,
    expiresAt: '2027-03-05T20:00:00.000Z',
    worker: null,
    ...over,
  };
}

const posting = { positionCode: 'COOK' as const, startAt: '2027-03-05T22:00:00.000Z', endAt: '2027-03-06T03:00:00.000Z' };

describe('RestaurantOfferCard', () => {
  afterEach(() => cleanup());

  it('shows the rate, the tip badge and the posting, and answers only an APPLIED application', () => {
    render(<RestaurantOfferCard offer={offer({})} posting={posting} restaurantId="r1" />);
    expect(screen.getByText('$18.00/hora')).toBeInTheDocument();
    expect(screen.getByText('Propinas: pozo común')).toHaveAttribute('data-tip-policy', 'POOLED');
    expect(screen.getByText(/Cocinero\/a/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aceptar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rechazar' })).toBeInTheDocument();
  });

  it('shows "Trabajador" and never the worker id', () => {
    const { container } = render(<RestaurantOfferCard offer={offer({})} posting={posting} restaurantId="r1" />);
    expect(screen.getByRole('heading', { name: 'Trabajador' })).toBeInTheDocument();
    expect(container.innerHTML).not.toContain(WORKER_ID);
  });

  it('shows an OFFER only as its status, with no buttons', () => {
    render(<RestaurantOfferCard offer={offer({ kind: 'OFFER', status: 'OFFERED' })} posting={posting} restaurantId="r1" />);
    expect(screen.getByText('Oferta enviada')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aceptar' })).toBeNull();
  });

  it('shows no answer buttons for an application that is already decided', () => {
    render(<RestaurantOfferCard offer={offer({ status: 'DECLINED' })} posting={posting} restaurantId="r1" />);
    expect(screen.getByText('Rechazada')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('renders no contact data', () => {
    const { container } = render(<RestaurantOfferCard offer={offer({ message: 'Llámame' })} posting={posting} restaurantId="r1" />);
    const text = container.textContent ?? '';
    expect(container.innerHTML).not.toMatch(/@|\d{10}/);
    expect(text).not.toMatch(/dirección|teléfono/i);
    expect(text).not.toContain('Llámame');
  });
});

describe('WorkerOfferCard', () => {
  afterEach(() => cleanup());

  it('shows the rate, the tip policy and the expiry in Puerto Rico time', () => {
    render(<WorkerOfferCard offer={offer({ kind: 'OFFER', status: 'OFFERED', tipPolicy: 'INDIVIDUAL', hourlyRateCents: 1250 })} />);
    expect(screen.getByText('$12.50/hora')).toBeInTheDocument();
    expect(screen.getByText('Propinas: individuales')).toBeInTheDocument();
    expect(screen.getByText(/^Vence /)).toHaveTextContent('4:00');
  });

  it('answers an OFFERED offer with Aceptar and Rechazar', () => {
    render(<WorkerOfferCard offer={offer({ kind: 'OFFER', status: 'OFFERED' })} />);
    const card = screen.getByRole('article');
    expect(within(card).getByRole('button', { name: 'Aceptar' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Rechazar' })).toBeInTheDocument();
  });

  it('shows the worker\'s own application as a status only', () => {
    render(<WorkerOfferCard offer={offer({ kind: 'APPLICATION', status: 'APPLIED' })} />);
    expect(screen.getByText('Solicitud pendiente')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('renders no contact data or raw ids', () => {
    const { container } = render(<WorkerOfferCard offer={offer({ kind: 'OFFER', status: 'OFFERED', message: 'Escríbeme a ana@example.com' })} />);
    expect(container.innerHTML).not.toMatch(/@|\d{10}/);
    expect(container.textContent ?? '').not.toMatch(/dirección|teléfono/i);
    expect(container.innerHTML).not.toContain(WORKER_ID);
  });
});
