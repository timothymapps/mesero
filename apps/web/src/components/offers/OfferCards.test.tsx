// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { OfferDto } from '@mesero/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./owner-actions', () => ({ respondToApplicationAction: vi.fn() }));
vi.mock('./worker-actions', () => ({ respondToOfferAction: vi.fn(), applyToPostingAction: vi.fn() }));

// RevealPhoneButton imports the reveal action (server-only); the card tests only need its presence.
vi.mock('../../actions/contact', () => ({ revealPhoneAction: vi.fn() }));

import { RestaurantOfferCard, WorkerOfferCard } from './OfferCards';
import { formatWindow } from 'components/gigs/format';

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
    match: null,
    job: null,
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

  it('an applicant closed because the owner chose someone else reads "No seleccionada" (T1818)', () => {
    const { rerender } = render(<RestaurantOfferCard offer={offer({ status: 'EXPIRED', filledElsewhere: true })} posting={posting} restaurantId="r1" />);
    expect(screen.getByText('No seleccionada')).toBeInTheDocument();
    expect(screen.queryByText('Vencida')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<RestaurantOfferCard offer={offer({ status: 'EXPIRED' })} posting={posting} restaurantId="r1" />);
    expect(screen.getByText('Vencida')).toBeInTheDocument();
    expect(screen.queryByText('No seleccionada')).toBeNull();
  });

  it('renders no contact data', () => {
    const { container } = render(<RestaurantOfferCard offer={offer({ message: 'Llámame' })} posting={posting} restaurantId="r1" />);
    const text = container.textContent ?? '';
    expect(container.innerHTML).not.toMatch(/@|\d{10}/);
    expect(text).not.toMatch(/dirección|teléfono/i);
    expect(text).not.toContain('Llámame');
  });
});

// T1821: the worker's card names the restaurant, the position, the shift's day and time, and the estimated pay.
describe('WorkerOfferCard job (T1821)', () => {
  afterEach(() => cleanup());
  const job = {
    restaurantName: 'La Placita',
    restaurantSlug: 'la-placita',
    positionCode: 'COOK' as const,
    startAt: '2027-03-05T22:00:00.000Z',
    endAt: '2027-03-06T03:00:00.000Z',
  };

  it('names the restaurant (linked to its page), the position, the window and the estimated pay, then answers', () => {
    render(<WorkerOfferCard offer={offer({ kind: 'OFFER', status: 'OFFERED', hourlyRateCents: 1800, job })} />);
    expect(screen.getByRole('link', { name: 'La Placita' })).toHaveAttribute('href', '/r/la-placita');
    expect(screen.getByText(/Cocinero\/a/)).toBeInTheDocument();
    expect(screen.getByText(formatWindow(job.startAt, job.endAt))).toBeInTheDocument();
    expect(screen.getByText('Pago estimado: $90.00')).toBeInTheDocument(); // 5 hours at $18.00/h
    expect(screen.getByRole('button', { name: 'Aceptar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rechazar' })).toBeInTheDocument();
  });

  it('an offer from before T1821 (no job) keeps the generic card without a restaurant link', () => {
    render(<WorkerOfferCard offer={offer({ kind: 'OFFER', status: 'OFFERED' })} />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText(/Pago estimado/)).toBeNull();
    expect(screen.getByText('Oferta de turno')).toBeInTheDocument();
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

  it('shows the expiry only while the application is pending (T1818)', () => {
    const { rerender } = render(<WorkerOfferCard offer={offer({ kind: 'APPLICATION', status: 'APPLIED' })} />);
    expect(screen.getByText(/^Vence /)).toBeInTheDocument();
    rerender(<WorkerOfferCard offer={offer({ kind: 'APPLICATION', status: 'ACCEPTED_BY_RESTAURANT' })} />);
    expect(screen.queryByText(/Vence/)).toBeNull();
    expect(screen.getByText('Aceptada')).toBeInTheDocument();
  });

  it('an application closed because another applicant was chosen reads "No seleccionada", not "Vencida" (T1818)', () => {
    const { rerender } = render(<WorkerOfferCard offer={offer({ kind: 'APPLICATION', status: 'EXPIRED', filledElsewhere: true })} />);
    expect(screen.getByText('No seleccionada')).toBeInTheDocument();
    expect(screen.queryByText('Vencida')).toBeNull();
    expect(screen.queryByText(/Vence/)).toBeNull();
    rerender(<WorkerOfferCard offer={offer({ kind: 'APPLICATION', status: 'EXPIRED' })} />);
    expect(screen.getByText('Vencida')).toBeInTheDocument();
  });
});

describe('E34 owner reviews an applicant: name, rating, positions and photo, never the phone', () => {
  afterEach(() => cleanup());

  const applicant = {
    userId: 'worker-sofia-1',
    firstName: 'Sofía',
    lastInitial: 'T',
    photoUrl: 'https://blob.example.com/photos/sofia.webp',
    positions: ['SERVER' as const, 'COOK' as const],
    cuisineTypes: [],
    ratingAvg: 4.8,
    ratingCount: 12,
  };

  it('shows the photo, "Sofía T.", the rating and the position chips of the applicant', () => {
    const { container } = render(<RestaurantOfferCard offer={offer({ worker: applicant })} posting={posting} restaurantId="r1" />);
    expect(screen.getByRole('heading', { name: 'Sofía T.' })).toBeInTheDocument();
    const photo = screen.getByRole('img', { name: 'Sofía T.' });
    expect(photo.tagName).toBe('IMG');
    expect(photo).toHaveAttribute('src', 'https://blob.example.com/photos/sofia.webp');
    expect(screen.getByText('★ 4.8 (12)')).toBeInTheDocument();
    expect(screen.getByText('Mesero/a')).toBeInTheDocument();
    expect(screen.getByText('Cocinero/a')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Trabajador' })).toBeNull();
    expect(container.innerHTML).not.toContain(WORKER_ID);
  });

  it('shows initials instead of a photo when the applicant has none, and "Nuevo" with no ratings', () => {
    render(<RestaurantOfferCard offer={offer({ worker: { ...applicant, photoUrl: null, ratingAvg: null, ratingCount: 0 } })} posting={posting} restaurantId="r1" />);
    const initials = screen.getByRole('img', { name: 'Sofía T.' });
    expect(initials.tagName).toBe('SPAN');
    expect(initials).toHaveTextContent('ST');
    expect(screen.getByText('Nuevo')).toBeInTheDocument();
    expect(screen.queryByText(/★/)).toBeNull();
  });

  it('never renders a phone-like number, even when the message or the summary carries one', () => {
    const { container } = render(
      <RestaurantOfferCard offer={offer({ message: 'Llámame al 787-555-0198', worker: applicant })} posting={posting} restaurantId="r1" />,
    );
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/\d{3}[-\s.]?\d{3}[-\s.]?\d{4}/);
    expect(text).not.toMatch(/\+\s?1/);
    expect(container.innerHTML).not.toMatch(/tel:|@/);
  });
});

describe('T1302 "Ver teléfono" on a booked application', () => {
  afterEach(() => cleanup());

  const booked = { kind: 'APPLICATION' as const, status: 'ACCEPTED_BY_RESTAURANT' as const };
  const confirmed = { status: 'CONFIRMED' as const, failureReason: null };

  it('shows the reveal button when the booking is confirmed and the server reports a live grant', () => {
    render(<RestaurantOfferCard offer={offer({ ...booked, match: confirmed })} posting={posting} restaurantId="r1" hasLiveGrant />);
    expect(screen.getByRole('button', { name: 'Ver teléfono' })).toBeInTheDocument();
  });

  it.each(['COMPLETED', 'PAID'] as const)('shows the reveal button for a %s match', (status) => {
    render(<RestaurantOfferCard offer={offer({ ...booked, match: { ...confirmed, status } })} posting={posting} restaurantId="r1" hasLiveGrant />);
    expect(screen.getByRole('button', { name: 'Ver teléfono' })).toBeInTheDocument();
  });

  it('hides the reveal button without a live grant', () => {
    render(<RestaurantOfferCard offer={offer({ ...booked, match: confirmed })} posting={posting} restaurantId="r1" />);
    expect(screen.queryByRole('button', { name: 'Ver teléfono' })).toBeNull();
  });

  it('hides the reveal button when the match is not booked, even with a live grant', () => {
    render(
      <RestaurantOfferCard
        offer={offer({ ...booked, match: { status: 'RESERVING', failureReason: null } })}
        posting={posting}
        restaurantId="r1"
        hasLiveGrant
      />,
    );
    expect(screen.queryByRole('button', { name: 'Ver teléfono' })).toBeNull();
  });

  it('hides the reveal button on a failed match or a pending application', () => {
    const { rerender } = render(
      <RestaurantOfferCard offer={offer({ ...booked, match: { status: 'FAILED', failureReason: 'WORKER_BUSY' } })} posting={posting} restaurantId="r1" hasLiveGrant />,
    );
    expect(screen.queryByRole('button', { name: 'Ver teléfono' })).toBeNull();
    rerender(<RestaurantOfferCard offer={offer({ status: 'APPLIED', match: confirmed })} posting={posting} restaurantId="r1" hasLiveGrant />);
    expect(screen.queryByRole('button', { name: 'Ver teléfono' })).toBeNull();
  });

  it('renders no phone number in the card before the owner asks for it', () => {
    const { container } = render(<RestaurantOfferCard offer={offer({ ...booked, match: confirmed })} posting={posting} restaurantId="r1" hasLiveGrant />);
    expect(container.textContent ?? '').not.toMatch(/\d{3}[-\s.]?\d{3}[-\s.]?\d{4}/);
    expect(container.innerHTML).not.toMatch(/tel:/);
  });
});

describe('T1301 a match that failed to assign', () => {
  afterEach(() => cleanup());

  const accepted = { kind: 'APPLICATION' as const, status: 'ACCEPTED_BY_RESTAURANT' as const };

  it('owner: WORKER_BUSY says the person already has a shift at that time, not "Aceptada"', () => {
    render(<RestaurantOfferCard offer={offer({ ...accepted, match: { status: 'FAILED', failureReason: 'WORKER_BUSY' } })} posting={posting} restaurantId="r1" />);
    expect(screen.getByText('No se pudo asignar: la persona ya tiene un turno a esa hora')).toBeInTheDocument();
    expect(screen.queryByText('Aceptada')).toBeNull();
  });

  it('owner: any other reason is the generic "No se pudo asignar"', () => {
    render(<RestaurantOfferCard offer={offer({ ...accepted, match: { status: 'FAILED', failureReason: 'SHIFT_TAKEN' } })} posting={posting} restaurantId="r1" />);
    expect(screen.getByText('No se pudo asignar')).toBeInTheDocument();
    expect(screen.queryByText(/la persona ya tiene/)).toBeNull();
  });

  it('owner: a match still reserving, or no match, keeps "Aceptada"', () => {
    const { rerender } = render(<RestaurantOfferCard offer={offer({ ...accepted, match: { status: 'RESERVING', failureReason: null } })} posting={posting} restaurantId="r1" />);
    expect(screen.getByText('Aceptada')).toBeInTheDocument();
    rerender(<RestaurantOfferCard offer={offer({ ...accepted, match: null })} posting={posting} restaurantId="r1" />);
    expect(screen.getByText('Aceptada')).toBeInTheDocument();
    expect(screen.queryByText(/No se pudo asignar/)).toBeNull();
  });

  it('worker: "Mis solicitudes" shows the busy reason for the worker', () => {
    render(<WorkerOfferCard offer={offer({ ...accepted, match: { status: 'FAILED', failureReason: 'WORKER_BUSY' } })} />);
    expect(screen.getByText('No se pudo asignar: ya tienes un turno a esa hora')).toBeInTheDocument();
    expect(screen.queryByText('Aceptada')).toBeNull();
  });

  it('worker: any other reason is the generic "No se pudo asignar"', () => {
    render(<WorkerOfferCard offer={offer({ ...accepted, match: { status: 'FAILED', failureReason: 'SHIFT_UNAVAILABLE' } })} />);
    expect(screen.getByText('No se pudo asignar')).toBeInTheDocument();
  });
});
